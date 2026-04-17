import assert from "node:assert/strict";
import { createBackendApp } from "../src/backend/app.mjs";
import { AppError } from "../src/backend/errors.mjs";
import { createRouteRegistry } from "../src/api/routes.mjs";

async function expectAppError(fn, code, label) {
  try {
    await fn();
  } catch (error) {
    if (error instanceof AppError && error.code === code) return error;
    throw error;
  }
  throw new Error(`Expected ${label} to fail with ${code}.`);
}

const app = createBackendApp({
  emailSender: () => {
    throw new Error("simulated email provider outage");
  }
});
const { services, store } = app;
const routes = createRouteRegistry(services);

assert.ok(routes.auth["POST /auth/users"]);
assert.ok(routes.workspaces["POST /workspaces/joint"]);
assert.ok(routes.debts["POST /debts"]);
assert.ok(routes.paymentPlanning["PUT /payment-plans"]);

const alice = await services.auth.getOrCreateUser({ email: "Alice@example.com", displayName: "Alice" });
const bob = await services.auth.getOrCreateUser({ email: "bob@example.com", displayName: "Bob" });
const charlie = await services.auth.getOrCreateUser({ email: "charlie@example.com", displayName: "Charlie" });

await services.currency.setRate({ baseCurrency: "USD", quoteCurrency: "AUD", rate: 1.5, effectiveAt: new Date("2026-04-17T00:00:00.000Z") });
await services.currency.setRate({ baseCurrency: "EUR", quoteCurrency: "AUD", rate: 1.65, effectiveAt: new Date("2026-04-17T00:00:00.000Z") });

const workspace = await services.workspace.createJointWorkspace({
  actorUserId: alice.id,
  name: "Alice and Bob",
  baseCurrency: "AUD"
});
assert.equal(workspace.type, "JOINT");
assert.equal(store.findById("users", alice.id).activeJointWorkspaceId, workspace.id);

const invite = await services.workspace.invitePartner({
  actorUserId: alice.id,
  workspaceId: workspace.id,
  email: bob.email,
  idempotencyKey: "bob-invite"
});
assert.equal(invite.status, "PENDING");
const inviteAudit = store.first("auditLogs", (log) => log.entityId === invite.id && log.action === "INVITE_SENT");
assert.match(inviteAudit.metadata.deliveryError, /simulated email provider outage/);

const accepted = await services.workspace.acceptInvite({ actorUserId: bob.id, tokenHash: invite.tokenHash });
assert.equal(accepted.invite.status, "ACCEPTED");
assert.equal(accepted.member.status, "ACTIVE");
assert.equal(services.workspace.listWorkspaceMembers({ actorUserId: alice.id, workspaceId: workspace.id }).length, 2);

await expectAppError(
  () => services.workspace.invitePartner({ actorUserId: alice.id, workspaceId: workspace.id, email: charlie.email }),
  "CONFLICT",
  "third active member invite"
);

const charlieWorkspace = await services.workspace.createJointWorkspace({
  actorUserId: charlie.id,
  name: "Charlie Joint",
  baseCurrency: "AUD"
});
await expectAppError(
  () => services.workspace.invitePartner({ actorUserId: charlie.id, workspaceId: charlieWorkspace.id, email: bob.email }),
  "CONFLICT",
  "second active joint workspace"
);

const debt = await services.debts.addDebt({
  actorUserId: alice.id,
  workspaceId: workspace.id,
  name: "Visa",
  type: "CREDIT_CARD",
  visibilityScope: "PERSONAL",
  originalCurrency: "USD",
  originalPrincipal: 5000,
  currentBalanceOriginal: 4500,
  annualInterestRate: 18.9,
  minimumPaymentOriginal: 150
});
assert.equal(debt.currentBalanceBase, 6750);
assert.equal(services.debts.listDebts({ actorUserId: bob.id, workspaceId: workspace.id }).length, 1);
await expectAppError(
  () => services.debts.updateDebt({ actorUserId: bob.id, debtId: debt.id, patch: { name: "Bob edit" } }),
  "PERMISSION_DENIED",
  "personal debt edit by non-owner"
);
const unlockedDebt = await services.debts.updateDebt({ actorUserId: alice.id, debtId: debt.id, patch: { accessMode: "UNLOCKED" } });
assert.equal(unlockedDebt.originalCurrency, "USD");
const bobEditedDebt = await services.debts.updateDebt({ actorUserId: bob.id, debtId: debt.id, patch: { currentBalanceOriginal: 4200 } });
assert.equal(bobEditedDebt.originalCurrency, "USD");
assert.equal(bobEditedDebt.currentBalanceBase, 6300);

const calculation = await services.debtCalculations.calculateDebt({
  actorUserId: bob.id,
  debtId: debt.id,
  monthlyPaymentOriginal: 500,
  extraPaymentOriginal: 50
});
assert.ok(calculation.monthsToPayoff > 0);
assert.equal(calculation.totalInterestBase, Number((calculation.totalInterestOriginal * 1.5).toFixed(2)));

const cycle = await services.paymentCycles.createOrGetCycle({
  actorUserId: alice.id,
  workspaceId: workspace.id,
  name: "April 2026",
  startsAt: "2026-04-01",
  endsAt: "2026-04-30",
  dueAt: "2026-04-28"
});
assert.equal(services.paymentCycles.getCycle({ actorUserId: bob.id, cycleId: cycle.id }).id, cycle.id);
assert.equal(
  (await services.paymentCycles.createOrGetCycle({ actorUserId: bob.id, workspaceId: workspace.id, name: "April 2026", startsAt: "2026-04-01", endsAt: "2026-04-30" })).id,
  cycle.id
);

const plan = await services.paymentPlanning.createOrUpdatePlan({
  actorUserId: bob.id,
  cycleId: cycle.id,
  debtId: debt.id,
  plannedAmountOriginal: 600
});
assert.equal(plan.debtId, debt.id);
assert.equal(plan.contributions.length, 2);
assert.equal(plan.plannedAmountBase, 900);

const updatedPlan = await services.paymentPlanning.createOrUpdatePlan({
  actorUserId: alice.id,
  cycleId: cycle.id,
  debtId: debt.id,
  plannedAmountOriginal: 700,
  contributions: [
    { userId: alice.id, amountBase: 700 },
    { userId: bob.id, amountBase: 350 }
  ]
});
assert.equal(updatedPlan.id, plan.id);
assert.equal(store.where("paymentContributions", (item) => item.paymentPlanId === plan.id && item.status === "PLANNED").length, 2);

const paymentEvent = await services.paymentPlanning.recordPayment({ actorUserId: alice.id, paymentPlanId: plan.id, note: "Paid from shared account" });
assert.equal(paymentEvent.status, "RECORDED");
const paidCycle = await services.paymentCycles.markCyclePaid({ actorUserId: bob.id, cycleId: cycle.id });
assert.equal(paidCycle.status, "PAID");

const investment = await services.investments.addInvestment({
  actorUserId: alice.id,
  workspaceId: workspace.id,
  name: "Global ETF",
  type: "ETF",
  visibilityScope: "SHARED",
  originalCurrency: "EUR",
  currentValueOriginal: 10000
});
assert.equal(investment.currentValueBase, 16500);
const updatedInvestment = await services.investments.updateInvestmentValue({
  actorUserId: bob.id,
  investmentId: investment.id,
  currentValueOriginal: 11000,
  note: "Quarterly update"
});
assert.equal(updatedInvestment.originalCurrency, "EUR");
assert.equal(updatedInvestment.currentValueBase, 18150);
assert.equal(store.where("investmentValueHistory", (item) => item.investmentId === investment.id).length, 2);
assert.equal(services.investments.listInvestments({ actorUserId: bob.id, workspaceId: workspace.id }).length, 1);

const supportRequest = await services.support.createSupportRequest({
  actorUserId: alice.id,
  workspaceId: workspace.id,
  subject: "Need help with split",
  body: "Can you explain the payment split?"
});
const supportNote = await services.support.addSupportNote({
  actorUserId: bob.id,
  supportRequestId: supportRequest.id,
  body: "Adding context from partner.",
  isInternal: false
});
assert.equal(supportNote.supportRequestId, supportRequest.id);

const majorAuditActions = new Set(store.data.auditLogs.map((log) => log.action));
for (const action of ["CREATE", "UPDATE", "INVITE_SENT", "INVITE_ACCEPTED", "PAYMENT_MARKED_PAID", "CALCULATION_RUN"]) {
  assert.ok(majorAuditActions.has(action), `missing audit action ${action}`);
}

console.log("Phase B verification passed.");
console.log("Verified flows:");
console.log("- create joint workspace");
console.log("- invite partner with email failure isolated from persistence");
console.log("- accept invite");
console.log("- prevent third active joint member");
console.log("- prevent invalid second joint membership");
console.log("- add/update debt with personal permission guard");
console.log("- calculate debt");
console.log("- create/get payment cycle");
console.log("- create/update payment plan");
console.log("- record payment and mark cycle paid");
console.log("- add/update investment while preserving original currency");
console.log("- support request and audit logging");
