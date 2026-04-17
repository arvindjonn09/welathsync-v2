import assert from "node:assert/strict";
import { createBackendApp } from "../src/backend/app.mjs";
import { createPrismaStore } from "../src/backend/prisma-store.mjs";
import { runDebtReminderSchedulingJob, runReminderDeliveryJob } from "../src/jobs/debt-reminder-job.mjs";
import { runFxRefreshJob } from "../src/jobs/fx-refresh-job.mjs";
import { runInvestmentStaleReminderJob } from "../src/jobs/investment-stale-job.mjs";
import { runPaymentCycleGenerationJob } from "../src/jobs/payment-cycle-generation-job.mjs";
import { nextMorningIst } from "../src/jobs/schedules.mjs";
import { addUtcDays } from "../src/lib/time.mjs";

const fixedNow = new Date("2026-04-10T08:00:00.000Z");
assert.equal(nextMorningIst(new Date("2026-04-10T00:00:00.000Z")).toISOString(), "2026-04-10T03:30:00.000Z");
assert.equal(nextMorningIst(new Date("2026-04-10T04:00:00.000Z")).toISOString(), "2026-04-11T03:30:00.000Z");
const store = await createPrismaStore({ now: () => fixedNow });
const app = createBackendApp({ store });
await app.store.reset();
const { services } = app;

await services.currency.setRate({ baseCurrency: "USD", quoteCurrency: "AUD", rate: 1.5, effectiveAt: new Date("2026-04-01T00:00:00.000Z") });
await services.currency.setRate({ baseCurrency: "EUR", quoteCurrency: "AUD", rate: 1.65, effectiveAt: new Date("2026-04-01T00:00:00.000Z") });

const aliceAuth = await services.auth.login({ email: "phase-d-alice@example.com", displayName: "Phase D Alice" });
const bob = await services.auth.getOrCreateUser({ email: "phase-d-bob@example.com", displayName: "Phase D Bob" });
const alice = aliceAuth.user;
const workspace = await services.workspace.createJointWorkspace({ actorUserId: alice.id, name: "Phase D Joint", baseCurrency: "AUD" });
const invite = await services.workspace.invitePartner({ actorUserId: alice.id, workspaceId: workspace.id, email: bob.email, idempotencyKey: "phase-d" });
await services.workspace.acceptInvite({ actorUserId: bob.id, tokenHash: invite.tokenHash });

const debt = await services.debts.addDebt({
  actorUserId: alice.id,
  workspaceId: workspace.id,
  name: "Phase D Visa",
  type: "CREDIT_CARD",
  visibilityScope: "SHARED",
  originalCurrency: "USD",
  originalPrincipal: 5000,
  currentBalanceOriginal: 4000,
  annualInterestRate: 18.9,
  minimumPaymentOriginal: 600,
  dueDayOfMonth: 17,
  nextDueDate: "2026-04-17T00:00:00.000Z"
});

const cycleResult = await runPaymentCycleGenerationJob({ store, auditLog: services.auditLog, monthsAhead: 1, dueDayByWorkspace: { [workspace.id]: 31 } });
assert.equal(cycleResult.created, 2);
const aprilCycle = store.first("paymentCycles", (cycle) => cycle.workspaceId === workspace.id && new Date(cycle.startsAt).getUTCMonth() === 3);
assert.equal(new Date(aprilCycle.dueAt).getUTCDate(), 30);
const cycleRepeat = await runPaymentCycleGenerationJob({ store, auditLog: services.auditLog, monthsAhead: 1, dueDayByWorkspace: { [workspace.id]: 31 } });
assert.equal(cycleRepeat.created, 0);

const reminderResult = await runDebtReminderSchedulingJob({ store, auditLog: services.auditLog });
assert.equal(reminderResult.jobsCreated, 3);
assert.equal(store.where("reminderRules", (rule) => rule.targetType === "DEBT" && rule.debtId === debt.id && rule.offsetDays === 7).length, 1);
assert.equal(store.where("reminderRules", (rule) => rule.targetType === "DEBT" && rule.debtId === debt.id && rule.offsetDays === 3).length, 1);
assert.equal(store.where("reminderRules", (rule) => rule.targetType === "DEBT" && rule.debtId === debt.id && rule.offsetDays === 0).length, 1);
assert.equal(store.first("reminderJobs", (job) => new Date(job.runAt).toISOString() === addUtcDays("2026-04-17T00:00:00.000Z", -7).toISOString()).status, "PENDING");
assert.equal(store.first("reminderJobs", (job) => new Date(job.runAt).toISOString() === addUtcDays("2026-04-17T00:00:00.000Z", -3).toISOString()).status, "PENDING");
assert.equal(store.first("reminderJobs", (job) => new Date(job.runAt).toISOString() === "2026-04-17T00:00:00.000Z").status, "PENDING");
const reminderRepeat = await runDebtReminderSchedulingJob({ store, auditLog: services.auditLog });
assert.equal(reminderRepeat.jobsCreated, 0);

const failingDelivery = await runReminderDeliveryJob({
  store,
  auditLog: services.auditLog,
  reminderSender: () => {
    throw new Error("mail outage");
  }
});
assert.equal(failingDelivery.failed, 2);
const failedJobs = store.where("reminderJobs", (job) => job.status === "FAILED");
assert.equal(failedJobs.length, 1);
assert.match(failedJobs[0].lastError, /mail outage/);

const retryDelivery = await runReminderDeliveryJob({
  store,
  auditLog: services.auditLog,
  reminderSender: () => true
});
assert.equal(retryDelivery.sent, 1);
assert.equal(store.where("reminderJobs", (job) => job.status === "SENT").length, 1);

await services.paymentPlanning.createOrUpdatePlan({
  actorUserId: alice.id,
  cycleId: aprilCycle.id,
  debtId: debt.id,
  plannedAmountOriginal: 600
});
await services.paymentCycles.markCyclePaid({ actorUserId: bob.id, cycleId: aprilCycle.id });
const cancelResult = await runDebtReminderSchedulingJob({ store, auditLog: services.auditLog });
assert.equal(cancelResult.jobsCancelled, 2);
assert.equal(store.where("reminderJobs", (job) => job.status === "PENDING").length, 0);

const oldInvestment = await services.investments.addInvestment({
  actorUserId: alice.id,
  workspaceId: workspace.id,
  name: "Old ETF",
  type: "ETF",
  visibilityScope: "SHARED",
  originalCurrency: "EUR",
  currentValueOriginal: 10000
});
await store.update("investments", oldInvestment.id, { valueUpdatedAt: "2026-03-01T00:00:00.000Z" });
const optionalInvestment = await services.investments.addInvestment({
  actorUserId: alice.id,
  workspaceId: workspace.id,
  name: "Fifteen Day ETF",
  type: "ETF",
  visibilityScope: "SHARED",
  originalCurrency: "EUR",
  currentValueOriginal: 1000,
  staleAfterDays: 15
});
await store.update("investments", optionalInvestment.id, { valueUpdatedAt: "2026-03-20T00:00:00.000Z" });
const staleResult = await runInvestmentStaleReminderJob({ store, auditLog: services.auditLog, includeOptional15Day: true });
assert.equal(staleResult.jobsCreated, 2);
assert.equal(store.where("reminderRules", (rule) => rule.targetType === "INVESTMENT" && rule.investmentId === oldInvestment.id && rule.offsetDays === 30).length, 1);
assert.equal(store.where("reminderRules", (rule) => rule.targetType === "INVESTMENT" && rule.investmentId === optionalInvestment.id && rule.offsetDays === 15).length, 1);
const staleRepeat = await runInvestmentStaleReminderJob({ store, auditLog: services.auditLog, includeOptional15Day: true });
assert.equal(staleRepeat.jobsCreated, 0);

const fxResult = await runFxRefreshJob({
  store,
  auditLog: services.auditLog,
  rateProvider: ({ baseCurrency, quoteCurrency }) => {
    if (baseCurrency === "USD" && quoteCurrency === "AUD") return 1.6;
    if (baseCurrency === "EUR" && quoteCurrency === "AUD") return 1.7;
    return 1;
  }
});
assert.equal(fxResult.ratesFetched >= 2, true);
const refreshedDebt = store.findById("debts", debt.id);
const refreshedInvestment = store.findById("investments", oldInvestment.id);
assert.equal(refreshedDebt.currentBalanceOriginal, 4000);
assert.equal(refreshedDebt.currentBalanceBase, 6400);
assert.equal(refreshedDebt.originalCurrency, "USD");
assert.equal(refreshedInvestment.currentValueOriginal, 10000);
assert.equal(refreshedInvestment.currentValueBase, 17000);
assert.equal(refreshedInvestment.originalCurrency, "EUR");

const failedFx = await runFxRefreshJob({
  store,
  auditLog: services.auditLog,
  rateProvider: () => {
    throw new Error("fx provider down");
  }
});
assert.equal(failedFx.failed, true);
assert.equal(store.where("exchangeRateRefreshLogs", (log) => log.status === "FAILED").length, 1);
assert.equal(store.findById("debts", debt.id).currentBalanceBase, 6400);

const jobLogs = store.where("auditLogs", (log) => log.entityType === "JobRun" || log.entityType === "ReminderJob" || log.entityType === "ExchangeRateRefreshLog");
assert.ok(jobLogs.length > 0);

await store.prisma.$disconnect();

console.log("Phase D verification passed.");
console.log("Verified cycle generation, debt reminders, delivery retry, investment stale reminders, FX refresh, failure logging, original currency preservation, and idempotency.");
