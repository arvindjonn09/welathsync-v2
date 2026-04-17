import assert from "node:assert/strict";
import { once } from "node:events";
import { resolve } from "node:path";
import { createBackendApp } from "../src/backend/app.mjs";
import { createHttpServer, requestJson } from "../src/api/http-server.mjs";

const app = createBackendApp({
  emailSender: () => {
    throw new Error("simulated email provider outage");
  }
});
const { services, store } = app;
await services.currency.setRate({ baseCurrency: "USD", quoteCurrency: "AUD", rate: 1.5, effectiveAt: new Date("2026-04-17T00:00:00.000Z") });
await services.currency.setRate({ baseCurrency: "EUR", quoteCurrency: "AUD", rate: 1.65, effectiveAt: new Date("2026-04-17T00:00:00.000Z") });

const server = createHttpServer({ services, publicDir: resolve("public") });
server.listen(0);
await once(server, "listening");
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}/api`;

try {
  const alice = await requestJson(baseUrl, "/auth/users", { method: "POST", body: { email: "alice@example.com", displayName: "Alice" } });
  const bob = await requestJson(baseUrl, "/auth/users", { method: "POST", body: { email: "bob@example.com", displayName: "Bob" } });

  const workspace = await requestJson(baseUrl, "/workspaces/joint", {
    method: "POST",
    body: { actorUserId: alice.id, name: "Alice and Bob", baseCurrency: "AUD" }
  });
  assert.equal(workspace.type, "JOINT");

  const invite = await requestJson(baseUrl, `/workspaces/${workspace.id}/invites`, {
    method: "POST",
    body: { actorUserId: alice.id, email: bob.email, idempotencyKey: "http-bob" }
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
      name: "Visa",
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
    body: { actorUserId: bob.id, monthlyPaymentOriginal: 500, extraPaymentOriginal: 50 }
  });
  assert.ok(calculation.monthsToPayoff > 0);

  const cycle = await requestJson(baseUrl, "/payment-cycles", {
    method: "POST",
    body: { actorUserId: alice.id, workspaceId: workspace.id, name: "April 2026", startsAt: "2026-04-01", endsAt: "2026-04-30" }
  });
  const fetchedCycle = await requestJson(baseUrl, `/payment-cycles/${cycle.id}?actorUserId=${bob.id}`);
  assert.equal(fetchedCycle.id, cycle.id);

  const plan = await requestJson(baseUrl, "/payment-plans", {
    method: "PUT",
    body: { actorUserId: bob.id, cycleId: cycle.id, debtId: debt.id, plannedAmountOriginal: 600 }
  });
  assert.equal(plan.plannedAmountBase, 900);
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
      name: "Global ETF",
      type: "ETF",
      visibilityScope: "SHARED",
      originalCurrency: "EUR",
      currentValueOriginal: 10000
    }
  });
  assert.equal(investment.currentValueBase, 16500);

  const updatedInvestment = await requestJson(baseUrl, `/investments/${investment.id}/value`, {
    method: "PATCH",
    body: { actorUserId: bob.id, currentValueOriginal: 11000, note: "Quarterly update" }
  });
  assert.equal(updatedInvestment.originalCurrency, "EUR");
  assert.equal(updatedInvestment.currentValueBase, 18150);

  const support = await requestJson(baseUrl, "/support/requests", {
    method: "POST",
    body: { actorUserId: alice.id, workspaceId: workspace.id, subject: "Help", body: "Need help with payment split." }
  });
  assert.equal(support.status, "OPEN");

  console.log("Phase B.5 HTTP verification passed.");
  console.log("Verified request/response behavior for workspace, invite, debt, calculation, cycle, payment plan, investment, and support flows.");
} finally {
  server.close();
}
