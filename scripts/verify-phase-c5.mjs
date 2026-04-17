import assert from "node:assert/strict";
import { once } from "node:events";
import { resolve } from "node:path";
import { createPersistentBackendApp } from "../src/backend/app.mjs";
import { createHttpServer, requestJson } from "../src/api/http-server.mjs";

const app = await createPersistentBackendApp({
  emailSender: () => {
    throw new Error("simulated email provider outage");
  }
});
await app.store.reset();
const { services, store } = app;
await services.currency.setRate({ baseCurrency: "USD", quoteCurrency: "AUD", rate: 1.5, effectiveAt: new Date("2026-04-17T00:00:00.000Z") });
await services.currency.setRate({ baseCurrency: "EUR", quoteCurrency: "AUD", rate: 1.65, effectiveAt: new Date("2026-04-17T00:00:00.000Z") });

const server = createHttpServer({ services, publicDir: resolve("public") });
server.listen(0);
await once(server, "listening");
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}/api`;

try {
  const aliceAuth = await requestJson(baseUrl, "/auth/login", {
    method: "POST",
    body: { email: "alice.persist@example.com", displayName: "Alice Persist" }
  });
  const alice = aliceAuth.user;
  assert.equal(aliceAuth.session.status, "ACTIVE");

  const bob = await requestJson(baseUrl, "/auth/users", {
    method: "POST",
    body: { email: "bob.persist@example.com", displayName: "Bob Persist" }
  });

  const workspace = await requestJson(baseUrl, "/workspaces/joint", {
    method: "POST",
    body: { actorUserId: alice.id, name: "Persistent Joint", baseCurrency: "AUD" }
  });

  const invite = await requestJson(baseUrl, `/workspaces/${workspace.id}/invites`, {
    method: "POST",
    body: { actorUserId: alice.id, email: bob.email, idempotencyKey: "persist-bob" }
  });
  assert.equal(invite.status, "PENDING");
  assert.match(store.first("auditLogs", (log) => log.entityId === invite.id).metadata.deliveryError, /simulated email provider outage/);

  const accepted = await requestJson(baseUrl, "/workspace-invites/accept", {
    method: "POST",
    body: { actorUserId: bob.id, tokenHash: invite.tokenHash }
  });
  assert.equal(accepted.invite.status, "ACCEPTED");

  const debt = await requestJson(baseUrl, "/debts", {
    method: "POST",
    body: {
      actorUserId: alice.id,
      workspaceId: workspace.id,
      name: "Persistent Visa",
      type: "CREDIT_CARD",
      visibilityScope: "SHARED",
      originalCurrency: "USD",
      originalPrincipal: 5000,
      currentBalanceOriginal: 4500,
      annualInterestRate: 18.9,
      minimumPaymentOriginal: 150
    }
  });
  assert.equal(debt.currentBalanceBase, 6750);

  const calculation = await requestJson(baseUrl, `/debts/${debt.id}/calculations`, {
    method: "POST",
    body: { actorUserId: alice.id, monthlyPaymentOriginal: 500, extraPaymentOriginal: 50 }
  });
  assert.ok(calculation.monthsToPayoff > 0);

  const cycle = await requestJson(baseUrl, "/payment-cycles", {
    method: "POST",
    body: { actorUserId: alice.id, workspaceId: workspace.id, name: "Persistent April", startsAt: "2026-04-01", endsAt: "2026-04-30" }
  });

  const plan = await requestJson(baseUrl, "/payment-plans", {
    method: "PUT",
    body: { actorUserId: bob.id, cycleId: cycle.id, debtId: debt.id, plannedAmountOriginal: 600 }
  });
  assert.equal(plan.contributions.length, 2);

  const updatedPlan = await requestJson(baseUrl, "/payment-plans", {
    method: "PUT",
    body: {
      actorUserId: alice.id,
      cycleId: cycle.id,
      debtId: debt.id,
      plannedAmountOriginal: 700,
      contributions: [
        { userId: alice.id, amountBase: 700 },
        { userId: bob.id, amountBase: 350 }
      ]
    }
  });
  assert.equal(updatedPlan.id, plan.id);

  const paidCycle = await requestJson(baseUrl, `/payment-cycles/${cycle.id}/mark-paid`, {
    method: "POST",
    body: { actorUserId: alice.id }
  });
  assert.equal(paidCycle.status, "PAID");

  const investment = await requestJson(baseUrl, "/investments", {
    method: "POST",
    body: {
      actorUserId: alice.id,
      workspaceId: workspace.id,
      name: "Persistent ETF",
      type: "ETF",
      visibilityScope: "SHARED",
      originalCurrency: "EUR",
      currentValueOriginal: 10000
    }
  });
  const updatedInvestment = await requestJson(baseUrl, `/investments/${investment.id}/value`, {
    method: "PATCH",
    body: { actorUserId: bob.id, currentValueOriginal: 11000, note: "Persistent update" }
  });
  assert.equal(updatedInvestment.currentValueBase, 18150);

  const support = await requestJson(baseUrl, "/support/requests", {
    method: "POST",
    body: { actorUserId: alice.id, workspaceId: workspace.id, subject: "Persistent help", body: "Please persist this." }
  });
  assert.equal(support.status, "OPEN");

  server.close();
  await once(server, "close");
  await store.prisma.$disconnect();

  const persistedApp = await createPersistentBackendApp();
  const persisted = persistedApp.store.data;
  assert.ok(persisted.users.some((user) => user.email === alice.email));
  assert.ok(persisted.authSessions.some((session) => session.userId === alice.id && session.status === "ACTIVE"));
  assert.ok(persisted.workspaces.some((item) => item.id === workspace.id));
  assert.ok(persisted.workspaceInvites.some((item) => item.id === invite.id && item.status === "ACCEPTED"));
  assert.ok(persisted.debts.some((item) => item.id === debt.id));
  assert.ok(persisted.debtCalculationResults.some((item) => item.id === calculation.id));
  assert.ok(persisted.paymentCycles.some((item) => item.id === cycle.id && item.status === "PAID"));
  assert.ok(persisted.paymentPlans.some((item) => item.id === plan.id));
  assert.ok(persisted.paymentContributions.filter((item) => item.paymentPlanId === plan.id && item.status === "PLANNED").length === 2);
  assert.ok(persisted.investments.some((item) => item.id === investment.id && item.currentValueBase === 18150));
  assert.ok(persisted.investmentValueHistory.filter((item) => item.investmentId === investment.id).length === 2);
  assert.ok(persisted.supportRequests.some((item) => item.id === support.id));
  assert.ok(persisted.auditLogs.length >= 10);
  await persistedApp.store.prisma.$disconnect();

  console.log("Phase C.5 persistence verification passed.");
  console.log("Verified auth/session, workspace, invite, debt, calculation, payment plan, paid cycle, investment, support, and audit persistence.");
} catch (error) {
  server.close();
  await store.prisma.$disconnect();
  throw error;
}
