import assert from "node:assert/strict";
import { createBackendApp } from "../src/backend/app.mjs";
import { createPrismaStore } from "../src/backend/prisma-store.mjs";
import { createHttpServer, requestJson } from "../src/api/http-server.mjs";
import { once } from "node:events";
import { resolve } from "node:path";

const fixedNow = new Date("2026-04-17T00:00:00.000Z");
const store = await createPrismaStore({ now: () => fixedNow });
await store.reset();
const app = createBackendApp({ store });
const { services } = app;

await services.currency.setRate({ baseCurrency: "USD", quoteCurrency: "AUD", rate: 1.5, effectiveAt: new Date("2026-04-01T00:00:00.000Z") });
await services.currency.setRate({ baseCurrency: "EUR", quoteCurrency: "AUD", rate: 1.65, effectiveAt: new Date("2026-04-01T00:00:00.000Z") });

const alice = (await services.auth.login({ email: "phase-e-alice@example.com", displayName: "Phase E Alice" })).user;
const bob = await services.auth.getOrCreateUser({ email: "phase-e-bob@example.com", displayName: "Phase E Bob" });
const workspace = await services.workspace.createJointWorkspace({ actorUserId: alice.id, name: "Phase E Joint", baseCurrency: "AUD" });
const invite = await services.workspace.invitePartner({ actorUserId: alice.id, workspaceId: workspace.id, email: bob.email, idempotencyKey: "phase-e" });
await services.workspace.acceptInvite({ actorUserId: bob.id, tokenHash: invite.tokenHash });

const debt = await services.debts.addDebt({
  actorUserId: alice.id,
  workspaceId: workspace.id,
  name: "Phase E Card",
  type: "CREDIT_CARD",
  visibilityScope: "SHARED",
  originalCurrency: "USD",
  originalPrincipal: 5000,
  currentBalanceOriginal: 3000,
  annualInterestRate: 18,
  minimumPaymentOriginal: 300,
  nextDueDate: "2026-04-30T00:00:00.000Z"
});
const cash = await services.investments.addInvestment({
  actorUserId: alice.id,
  workspaceId: workspace.id,
  name: "Emergency Cash",
  type: "CASH",
  visibilityScope: "SHARED",
  originalCurrency: "AUD",
  currentValueOriginal: 1200
});
const etf = await services.investments.addInvestment({
  actorUserId: alice.id,
  workspaceId: workspace.id,
  name: "Phase E ETF",
  type: "ETF",
  visibilityScope: "SHARED",
  originalCurrency: "EUR",
  currentValueOriginal: 2000
});
await store.update("investments", etf.id, { valueUpdatedAt: "2026-03-01T00:00:00.000Z" });

const cycle = await services.paymentCycles.createOrGetCycle({
  actorUserId: alice.id,
  workspaceId: workspace.id,
  name: "April 2026",
  startsAt: "2026-04-01",
  endsAt: "2026-04-30",
  dueAt: "2026-04-30"
});
const plan = await services.paymentPlanning.createOrUpdatePlan({
  actorUserId: alice.id,
  cycleId: cycle.id,
  debtId: debt.id,
  plannedAmountOriginal: 300
});
await services.paymentPlanning.recordPayment({ actorUserId: alice.id, paymentPlanId: plan.id, paidAt: "2026-04-15T00:00:00.000Z", note: "April payment" });
await services.debtCalculations.calculateDebt({ actorUserId: alice.id, debtId: debt.id, monthlyPaymentOriginal: 300, extraPaymentOriginal: 0 });
await store.insert("reminderJobs", {
  workspaceId: workspace.id,
  ruleId: "synthetic-rule",
  status: "PENDING",
  runAt: "2026-04-23T00:00:00.000Z",
  attempts: 0
}, "reminderjob");

const insights = services.insights.getWorkspaceInsights({ actorUserId: alice.id, workspaceId: workspace.id });
assert.equal(insights.workspace.baseCurrency, "AUD");

assert.equal(insights.topActions.length, 3);
assert.ok(insights.topActions.some((action) => action.actionType === "extra-payment"));
assert.ok(insights.topActions.some((action) => action.actionType === "safety-buffer"));
assert.ok(insights.topActions.some((action) => action.actionType === "debt-vs-investment"));

assert.equal(insights.paymentHistory.length, 1);
assert.equal(insights.paymentHistory[0].amountBase, 450);
assert.equal(insights.paymentHistory[0].currency, "AUD");

assert.equal(insights.actualVsPlanned.totalPlannedBase, 450);
assert.equal(insights.actualVsPlanned.totalActualBase, 450);
assert.equal(insights.actualVsPlanned.cycles[0].varianceBase, 0);

assert.equal(insights.debtPayoffProjection.totalDebtBase, 4500);
assert.equal(insights.debtPayoffProjection.debts[0].debtName, "Phase E Card");
assert.ok(insights.debtPayoffProjection.debts[0].monthsToPayoff > 0);
assert.ok(insights.debtPayoffProjection.debts[0].totalInterestBase > 0);

assert.equal(insights.extraPaymentImpact.bestDebt.debtId, debt.id);
assert.ok(insights.extraPaymentImpact.bestDebt.interestSavedBase > 0);
assert.ok(insights.extraPaymentImpact.bestDebt.monthsSaved > 0);

assert.equal(insights.netPositionProjection.points[0].investmentBase, 4500);
assert.equal(insights.netPositionProjection.points[0].debtBase, 4500);
assert.equal(insights.netPositionProjection.points[0].netBase, 0);

assert.equal(insights.debtVsInvestmentGuidance.recommendation, "Prioritize extra debt payments before new investments.");
assert.equal(insights.safetyBufferSummary.cashBase, 1200);
assert.equal(insights.safetyBufferSummary.averageMonthlyPlannedBase, 450);
assert.equal(insights.safetyBufferSummary.status, "thin");

assert.ok(insights.timeline.some((item) => item.type === "payment-event"));
assert.ok(insights.timeline.some((item) => item.type === "debt-payoff"));
assert.ok(insights.timeline.some((item) => item.type === "reminder"));

assert.ok(insights.behaviorInsights.some((item) => item.type === "payment-follow-through"));
assert.ok(insights.behaviorInsights.some((item) => item.type === "stale-values"));

const sparseUser = await services.auth.getOrCreateUser({ email: "phase-e-sparse@example.com", displayName: "Sparse" });
const sparseWorkspace = await services.workspace.createJointWorkspace({ actorUserId: sparseUser.id, name: "Sparse Joint", baseCurrency: "AUD" });
const sparse = services.insights.getWorkspaceInsights({ actorUserId: sparseUser.id, workspaceId: sparseWorkspace.id });
assert.ok(sparse.behaviorInsights.some((item) => item.type === "sparse-data"));
assert.equal(sparse.topActions[0].actionType, "maintenance");

const server = createHttpServer({ services, publicDir: resolve("public") });
server.listen(0);
await once(server, "listening");
const { port } = server.address();
const httpInsights = await requestJson(`http://127.0.0.1:${port}/api`, `/workspaces/${workspace.id}/insights?actorUserId=${alice.id}`);
assert.equal(httpInsights.actualVsPlanned.totalActualBase, 450);
server.close();
await once(server, "close");

await store.prisma.$disconnect();

console.log("Phase E verification passed.");
console.log("Verified top actions, payment history, actual vs planned, payoff projection, extra payment impact, net projection, guidance, safety buffer, timeline, sparse behavior, and API wiring.");
