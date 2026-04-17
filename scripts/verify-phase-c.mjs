import assert from "node:assert/strict";
import { once } from "node:events";
import { resolve } from "node:path";
import { createBackendApp } from "../src/backend/app.mjs";
import { createHttpServer, requestJson } from "../src/api/http-server.mjs";

const app = createBackendApp();
const { services } = app;
await services.currency.setRate({ baseCurrency: "USD", quoteCurrency: "AUD", rate: 1.5, effectiveAt: new Date("2026-04-17T00:00:00.000Z") });
await services.currency.setRate({ baseCurrency: "EUR", quoteCurrency: "AUD", rate: 1.65, effectiveAt: new Date("2026-04-17T00:00:00.000Z") });

const server = createHttpServer({ services, publicDir: resolve("public") });
server.listen(0);
await once(server, "listening");
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;

try {
  const html = await fetch(`${baseUrl}/`).then((response) => response.text());
  const js = await fetch(`${baseUrl}/app.js`).then((response) => response.text());

  for (const label of [
    "Signup / Login",
    "Joint Account",
    "Dashboard",
    "Debts",
    "Debt Detail",
    "Payment Planning",
    "Investments",
    "Insights",
    "Settings",
    "Support"
  ]) {
    assert.ok(html.includes(label), `missing screen: ${label}`);
  }

  for (const endpoint of [
    "/auth/users",
    "/workspaces/joint",
    "/workspace-invites/accept",
    "/debts",
    "/payment-cycles",
    "/payment-plans",
    "/investments",
    "/support/requests"
  ]) {
    assert.ok(js.includes(endpoint), `frontend is not calling ${endpoint}`);
  }

  const alice = await requestJson(`${baseUrl}/api`, "/auth/users", { method: "POST", body: { email: "alice@example.com", displayName: "Alice" } });
  const bob = await requestJson(`${baseUrl}/api`, "/auth/users", { method: "POST", body: { email: "bob@example.com", displayName: "Bob" } });
  const workspace = await requestJson(`${baseUrl}/api`, "/workspaces/joint", { method: "POST", body: { actorUserId: alice.id, name: "Thin UI Workspace", baseCurrency: "AUD" } });
  const invite = await requestJson(`${baseUrl}/api`, `/workspaces/${workspace.id}/invites`, { method: "POST", body: { actorUserId: alice.id, email: bob.email } });
  await requestJson(`${baseUrl}/api`, "/workspace-invites/accept", { method: "POST", body: { actorUserId: bob.id, tokenHash: invite.tokenHash } });
  const debt = await requestJson(`${baseUrl}/api`, "/debts", {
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
  await requestJson(`${baseUrl}/api`, `/debts/${debt.id}/calculations`, { method: "POST", body: { actorUserId: alice.id, monthlyPaymentOriginal: 500, extraPaymentOriginal: 50 } });
  const cycle = await requestJson(`${baseUrl}/api`, "/payment-cycles", { method: "POST", body: { actorUserId: alice.id, workspaceId: workspace.id, name: "Thin cycle", startsAt: "2026-04-01", endsAt: "2026-04-30" } });
  await requestJson(`${baseUrl}/api`, "/payment-plans", { method: "PUT", body: { actorUserId: alice.id, cycleId: cycle.id, debtId: debt.id, plannedAmountOriginal: 600 } });
  await requestJson(`${baseUrl}/api`, `/payment-cycles/${cycle.id}/mark-paid`, { method: "POST", body: { actorUserId: alice.id } });
  const investment = await requestJson(`${baseUrl}/api`, "/investments", { method: "POST", body: { actorUserId: alice.id, workspaceId: workspace.id, name: "ETF", type: "ETF", visibilityScope: "SHARED", originalCurrency: "EUR", currentValueOriginal: 10000 } });
  await requestJson(`${baseUrl}/api`, `/investments/${investment.id}/value`, { method: "PATCH", body: { actorUserId: bob.id, currentValueOriginal: 11000 } });
  await requestJson(`${baseUrl}/api`, "/support/requests", { method: "POST", body: { actorUserId: alice.id, workspaceId: workspace.id, subject: "Help", body: "Thin UI support request." } });

  console.log("Phase C verification passed.");
  console.log("Thin frontend screens are present and core flows work through real HTTP API calls.");
} finally {
  server.close();
}
