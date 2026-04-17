import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { once } from "node:events";
import { resolve } from "node:path";
import { createBackendApp } from "../src/backend/app.mjs";
import { createPrismaStore } from "../src/backend/prisma-store.mjs";
import { createHttpServer, requestJson } from "../src/api/http-server.mjs";

const store = await createPrismaStore({ now: () => new Date("2026-04-17T00:00:00.000Z") });
await store.reset();
const app = createBackendApp({ store });
const { services } = app;

await services.currency.setRate({ baseCurrency: "USD", quoteCurrency: "AUD", rate: 1.5, effectiveAt: "2026-04-01T00:00:00.000Z" });
const admin = (await services.auth.login({ email: "admin@example.com", displayName: "Admin" })).user;
const user = (await services.auth.login({ email: "user@example.com", displayName: "User" })).user;
const partner = await services.auth.getOrCreateUser({ email: "partner@example.com", displayName: "Partner" });
const workspace = await services.workspace.createJointWorkspace({ actorUserId: user.id, name: "Phase F Joint", baseCurrency: "AUD" });
const invite = await services.workspace.invitePartner({ actorUserId: user.id, workspaceId: workspace.id, email: partner.email });
await services.workspace.acceptInvite({ actorUserId: partner.id, tokenHash: invite.tokenHash });
const debt = await services.debts.addDebt({ actorUserId: user.id, workspaceId: workspace.id, name: "Admin Visible Debt", type: "CREDIT_CARD", visibilityScope: "SHARED", originalCurrency: "USD", originalPrincipal: 1000, currentBalanceOriginal: 900, annualInterestRate: 12, minimumPaymentOriginal: 100 });
const cycle = await services.paymentCycles.createOrGetCycle({ actorUserId: user.id, workspaceId: workspace.id, name: "April", startsAt: "2026-04-01", endsAt: "2026-04-30" });
await services.paymentPlanning.createOrUpdatePlan({ actorUserId: user.id, cycleId: cycle.id, debtId: debt.id, plannedAmountOriginal: 100 });
const support = await services.support.createSupportRequest({ actorUserId: user.id, workspaceId: workspace.id, subject: "Phase F help", body: "Need help." });
const rule = await store.insert("reminderRules", { workspaceId: workspace.id, targetType: "DEBT", debtId: debt.id, status: "ACTIVE", channel: "EMAIL", offsetDays: 7, nextRunAt: "2026-04-23T00:00:00.000Z" }, "rule");
await store.insert("reminderJobs", { workspaceId: workspace.id, ruleId: rule.id, status: "FAILED", runAt: "2026-04-23T00:00:00.000Z", attempts: 1, lastError: "mail failed" }, "reminderjob");
await store.insert("exchangeRateRefreshLogs", { provider: "MANUAL", status: "FAILED", startedAt: "2026-04-17T00:00:00.000Z", finishedAt: "2026-04-17T00:01:00.000Z", ratesFetched: 0, errorMessage: "fx failed" }, "fxlog");

const server = createHttpServer({ services, publicDir: resolve("public") });
server.listen(0);
await once(server, "listening");
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}/api`;

const overview = await requestJson(baseUrl, "/admin/overview");
assert.equal(overview.activeUsers, 3);
assert.equal(overview.jointWorkspaces, 1);
assert.equal(overview.failedReminders, 1);
assert.equal(overview.openSupport, 1);
assert.equal(overview.failedFx, 1);

const users = await requestJson(baseUrl, "/admin/users?query=user&status=ACTIVE");
assert.equal(users.length, 1);
assert.equal(users[0].email, user.email);
assert.equal(Object.hasOwn(users[0], "passwordHash"), false);

const accounts = await requestJson(baseUrl, "/admin/joint-accounts?query=Phase%20F&status=ACTIVE");
assert.equal(accounts.length, 1);
assert.equal(accounts[0].activeMembers, 2);

await assert.rejects(
  () => requestJson(baseUrl, `/admin/joint-accounts/${workspace.id}/archive`, { method: "POST", body: { adminUserId: admin.id, confirmation: "ARCHIVE WRONG" } }),
  /Confirmation/
);
const archived = await requestJson(baseUrl, `/admin/joint-accounts/${workspace.id}/archive`, { method: "POST", body: { adminUserId: admin.id, confirmation: "ARCHIVE Phase F Joint" } });
assert.equal(archived.status, "ARCHIVED");

const reminders = await requestJson(baseUrl, "/admin/reminders?status=FAILED");
assert.equal(reminders.length, 1);
assert.equal(reminders[0].lastError, "mail failed");

const supportInbox = await requestJson(baseUrl, "/admin/support?status=OPEN");
assert.equal(supportInbox.length, 1);
assert.equal(supportInbox[0].subject, "Phase F help");
const supportUpdated = await requestJson(baseUrl, `/admin/support/${support.id}/status`, { method: "PATCH", body: { adminUserId: admin.id, status: "RESOLVED" } });
assert.equal(supportUpdated.status, "RESOLVED");

const fx = await requestJson(baseUrl, "/admin/fx");
assert.ok(fx.latestRates.length >= 1);
assert.ok(fx.refreshLogs.some((log) => log.status === "FAILED"));

const auditLogs = await requestJson(baseUrl, "/admin/audit-logs?limit=100");
assert.ok(auditLogs.some((log) => log.entityType === "Workspace" && log.metadata?.action === "archive-joint-account"));
assert.ok(auditLogs.some((log) => log.entityType === "SupportRequest" && log.metadata?.action === "update-support-status"));

const settings = await requestJson(baseUrl, "/admin/settings");
assert.equal(settings.financeDetailsDefault, "limited");
assert.equal(settings.riskyActionConfirmation, "required");

const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const js = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
const css = await readFile(new URL("../public/styles.css", import.meta.url), "utf8");

for (const text of ["Admin Console", "Overview", "Users", "Joint Accounts", "Reminders", "Support Inbox", "FX Monitor", "Audit Logs", "Admin Settings", "Dashboard", "Debts", "Investments", "Insights", "Settings"]) {
  assert.ok(html.includes(text), `missing UI text: ${text}`);
}
for (const endpoint of ["/admin/overview", "/admin/users", "/admin/joint-accounts", "/admin/reminders", "/admin/support", "/admin/fx", "/admin/audit-logs", "/admin/settings"]) {
  assert.ok(js.includes(endpoint), `missing admin API call: ${endpoint}`);
}
assert.ok(html.includes("supportDialog"));
assert.ok(html.includes("confirmDialog"));
assert.ok(css.includes("@media (max-width: 720px)"));
assert.ok(css.includes("grid-template-columns: repeat(auto-fit"));

server.close();
await once(server, "close");
await store.prisma.$disconnect();

console.log("Phase F verification passed.");
console.log("Verified admin overview, users, joint accounts, risky confirmations, reminders, support, FX, audit logs, UI wrappers, support modal, and responsive CSS.");
