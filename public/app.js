const state = loadState();
const logEl = document.querySelector("#activityLog");
const API_BASE_URL = window.WEALTHSYNC_API_BASE_URL || "http://127.0.0.1:7001/api";

let pendingConfirmation = null;

setDefaultDates();
bindForms();
bindAdminControls();
bindViewTabs();
render();

function bindForms() {
  onSubmit("#authForm", async (data) => {
    const authResult = await api("/auth/login", { method: "POST", body: data });
    state.currentUser = authResult.user;
    state.session = authResult.session;
    saveState();
    log("Signed in", authResult);
  });
  onSubmit("#workspaceForm", async (data) => {
    requireUser();
    state.workspace = await api("/workspaces/joint", { method: "POST", body: { actorUserId: state.currentUser.id, name: data.name, baseCurrency: data.baseCurrency } });
    saveState();
    log("Created joint workspace", state.workspace);
  });
  onSubmit("#inviteForm", async (data) => {
    requireWorkspace();
    state.invite = await api(`/workspaces/${state.workspace.id}/invites`, { method: "POST", body: { actorUserId: state.currentUser.id, email: data.email, idempotencyKey: `ui-${data.email}` } });
    document.querySelector("#acceptInviteForm [name=tokenHash]").value = state.invite.tokenHash;
    saveState();
    log("Created invite", state.invite);
  });
  onSubmit("#acceptInviteForm", async (data) => {
    requireInvite();
    const partner = await api("/auth/users", { method: "POST", body: { email: state.invite.email, displayName: data.displayName } });
    const accepted = await api("/workspace-invites/accept", { method: "POST", body: { actorUserId: partner.id, tokenHash: data.tokenHash } });
    state.partner = partner;
    saveState();
    log("Accepted invite", accepted);
  });
  onSubmit("#debtForm", async (data) => {
    requireWorkspace();
    const debt = await api("/debts", {
      method: "POST",
      body: {
        actorUserId: state.currentUser.id,
        workspaceId: state.workspace.id,
        name: data.name,
        type: data.type,
        visibilityScope: data.visibilityScope,
        originalCurrency: data.originalCurrency,
        originalPrincipal: Number(data.originalPrincipal),
        currentBalanceOriginal: Number(data.currentBalanceOriginal),
        annualInterestRate: Number(data.annualInterestRate),
        minimumPaymentOriginal: Number(data.minimumPaymentOriginal || 0)
      }
    });
    state.selectedDebtId = debt.id;
    await refreshData();
    log("Added debt", debt);
  });
  onSubmit("#calculationForm", async (data) => {
    const result = await api(`/debts/${data.debtId}/calculations`, { method: "POST", body: { actorUserId: state.currentUser.id, monthlyPaymentOriginal: Number(data.monthlyPaymentOriginal), extraPaymentOriginal: Number(data.extraPaymentOriginal || 0) } });
    document.querySelector("#calculationResult").textContent = `Payoff: ${result.monthsToPayoff} months. Interest: ${money(result.totalInterestBase)} base.`;
    log("Calculated debt", result);
  });
  onSubmit("#cycleForm", async (data) => {
    requireWorkspace();
    state.cycle = await api("/payment-cycles", { method: "POST", body: { actorUserId: state.currentUser.id, workspaceId: state.workspace.id, ...data } });
    saveState();
    log("Got payment cycle", state.cycle);
  });
  onSubmit("#planForm", async (data) => {
    if (!state.cycle) throw new Error("Create a payment cycle first.");
    state.plan = await api("/payment-plans", { method: "PUT", body: { actorUserId: state.currentUser.id, cycleId: state.cycle.id, debtId: data.debtId, plannedAmountOriginal: Number(data.plannedAmountOriginal) } });
    saveState();
    log("Saved payment plan", state.plan);
  });
  document.querySelector("#markPaidButton").addEventListener("click", runAction(async () => {
    if (!state.cycle) throw new Error("Create a payment cycle first.");
    state.cycle = await api(`/payment-cycles/${state.cycle.id}/mark-paid`, { method: "POST", body: { actorUserId: state.currentUser.id } });
    saveState();
    log("Marked cycle paid", state.cycle);
  }));
  onSubmit("#investmentForm", async (data) => {
    requireWorkspace();
    const investment = await api("/investments", { method: "POST", body: { actorUserId: state.currentUser.id, workspaceId: state.workspace.id, name: data.name, type: data.type, visibilityScope: data.visibilityScope, originalCurrency: data.originalCurrency, currentValueOriginal: Number(data.currentValueOriginal) } });
    state.selectedInvestmentId = investment.id;
    await refreshData();
    log("Added investment", investment);
  });
  onSubmit("#investmentValueForm", async (data) => {
    const investment = await api(`/investments/${data.investmentId}/value`, { method: "PATCH", body: { actorUserId: state.currentUser.id, currentValueOriginal: Number(data.currentValueOriginal), note: "UI update" } });
    await refreshData();
    log("Updated investment value", investment);
  });
  onSubmit("#supportForm", async (data) => {
    requireWorkspace();
    const request = await api("/support/requests", { method: "POST", body: { actorUserId: state.currentUser.id, workspaceId: state.workspace.id, ...data } });
    document.querySelector("#supportDialog").close();
    log("Created support request", request);
  });
  document.querySelector("#refreshDataButton").addEventListener("click", runAction(refreshData));
  document.querySelector("#refreshInsightsButton").addEventListener("click", runAction(refreshInsights));
  document.querySelector("#supportButton").addEventListener("click", () => document.querySelector("#supportDialog").showModal());
  document.querySelector("#closeSupportButton").addEventListener("click", () => document.querySelector("#supportDialog").close());
  document.querySelector("#resetStateButton").addEventListener("click", () => {
    localStorage.removeItem("wealthsync.thin.state");
    location.reload();
  });
  document.querySelector("#cancelConfirmButton").addEventListener("click", () => document.querySelector("#confirmDialog").close());
  onSubmit("#confirmForm", async () => {
    const value = document.querySelector("#confirmInput").value;
    if (!pendingConfirmation) return;
    await pendingConfirmation(value);
    pendingConfirmation = null;
    document.querySelector("#confirmDialog").close();
  });
}

function bindAdminControls() {
  document.querySelector("#refreshAdminButton").addEventListener("click", runAction(refreshAdmin));
  document.querySelector("#adminUserSearch").addEventListener("input", debounce(() => runAction(refreshAdminUsers)(), 250));
  document.querySelector("#adminUserStatus").addEventListener("change", runAction(refreshAdminUsers));
  document.querySelector("#adminWorkspaceSearch").addEventListener("input", debounce(() => runAction(refreshAdminJointAccounts)(), 250));
  document.querySelector("#adminWorkspaceStatus").addEventListener("change", runAction(refreshAdminJointAccounts));
}

function bindViewTabs() {
  document.querySelectorAll(".tab-button").forEach((button) => {
    button.addEventListener("click", () => {
      document.querySelectorAll(".view").forEach((view) => view.classList.add("hidden"));
      document.querySelector(`#${button.dataset.view}`).classList.remove("hidden");
      document.querySelectorAll(".tab-button").forEach((tab) => tab.setAttribute("aria-pressed", String(tab === button)));
      if (button.dataset.view === "adminView") runAction(refreshAdmin)();
    });
  });
  document.querySelector('.tab-button[data-view="userView"]').setAttribute("aria-pressed", "true");
}

async function refreshData() {
  if (!state.currentUser || !state.workspace) return render();
  state.debts = await api(`/workspaces/${state.workspace.id}/debts?actorUserId=${state.currentUser.id}`);
  state.investments = await api(`/workspaces/${state.workspace.id}/investments?actorUserId=${state.currentUser.id}`);
  await refreshInsights();
  saveState();
  render();
}

async function refreshInsights() {
  if (!state.currentUser || !state.workspace) return render();
  state.insights = await api(`/workspaces/${state.workspace.id}/insights?actorUserId=${state.currentUser.id}`);
  saveState();
  render();
}

async function refreshAdmin() {
  state.admin = state.admin || {};
  state.admin.overview = await api("/admin/overview");
  await Promise.all([refreshAdminUsers(), refreshAdminJointAccounts(), refreshAdminOperations()]);
  renderAdmin();
}

async function refreshAdminUsers() {
  const query = encodeURIComponent(document.querySelector("#adminUserSearch").value);
  const status = encodeURIComponent(document.querySelector("#adminUserStatus").value);
  state.admin = state.admin || {};
  state.admin.users = await api(`/admin/users?query=${query}&status=${status}`);
  renderAdmin();
}

async function refreshAdminJointAccounts() {
  const query = encodeURIComponent(document.querySelector("#adminWorkspaceSearch").value);
  const status = encodeURIComponent(document.querySelector("#adminWorkspaceStatus").value);
  state.admin = state.admin || {};
  state.admin.jointAccounts = await api(`/admin/joint-accounts?query=${query}&status=${status}`);
  renderAdmin();
}

async function refreshAdminOperations() {
  state.admin.reminders = await api("/admin/reminders");
  state.admin.support = await api("/admin/support");
  state.admin.fx = await api("/admin/fx");
  state.admin.auditLogs = await api("/admin/audit-logs?limit=50");
  state.admin.settings = await api("/admin/settings");
}

function render() {
  document.querySelector("#sessionSummary").textContent = state.currentUser ? `${state.currentUser.displayName || state.currentUser.email}${state.workspace ? ` in ${state.workspace.name}` : ""}` : "Not signed in";
  const debts = state.debts || [];
  const investments = state.investments || [];
  const debtTotal = debts.reduce((sum, debt) => sum + Number(debt.currentBalanceBase), 0);
  const investmentTotal = investments.reduce((sum, investment) => sum + Number(investment.currentValueBase), 0);
  document.querySelector("#dashboardSummary").innerHTML = statCards([
    ["Base currency", state.workspace?.baseCurrency || "None"],
    ["Debt total", money(debtTotal)],
    ["Investment total", money(investmentTotal)],
    ["Net position", money(investmentTotal - debtTotal)]
  ]);
  document.querySelector("#dashboardActions").innerHTML = renderItems(state.insights?.topActions || [], (action) => `<strong>${escapeHtml(action.title)}</strong><br>${escapeHtml(action.reason)}`, "No actions yet.");
  document.querySelector("#debtsList").innerHTML = renderItems(debts, (debt) => `<strong>${escapeHtml(debt.name)}</strong><br>${debt.type} &middot; ${debt.visibilityScope}<br>${money(debt.currentBalanceOriginal)} ${debt.originalCurrency} / ${money(debt.currentBalanceBase)} ${debt.baseCurrency}`, "No debts yet.");
  document.querySelector("#investmentsList").innerHTML = renderItems(investments, (investment) => `<strong>${escapeHtml(investment.name)}</strong><br>${investment.type} &middot; ${investment.visibilityScope}<br>${money(investment.currentValueOriginal)} ${investment.originalCurrency} / ${money(investment.currentValueBase)} ${investment.baseCurrency}`, "No investments yet.");
  fillSelect("#calculationForm [name=debtId]", debts, state.selectedDebtId);
  fillSelect("#planForm [name=debtId]", debts, state.selectedDebtId);
  fillSelect("#investmentValueForm [name=investmentId]", investments, state.selectedInvestmentId);
  document.querySelector("#planningSummary").innerHTML = renderItems([
    { label: "Cycle", value: state.cycle ? `${state.cycle.name} (${state.cycle.status})` : "none yet" },
    { label: "Plan", value: state.plan ? `${money(state.plan.plannedAmountBase)} base, ${state.plan.contributions?.length || 0} contributions` : "none yet" }
  ], (item) => `<strong>${item.label}</strong><br>${item.value}`);
  document.querySelector("#settingsSummary").innerHTML = renderItems([
    { label: "User", value: state.currentUser?.email || "none" },
    { label: "Session", value: state.session?.status || "none" },
    { label: "Workspace", value: state.workspace?.name || "none" },
    { label: "Partner", value: state.partner?.email || "not accepted yet" }
  ], (item) => `<strong>${item.label}</strong><br>${escapeHtml(item.value)}`);
  renderInsights();
  renderAdmin();
}

function renderInsights() {
  const insights = state.insights;
  document.querySelector("#topActionsList").innerHTML = renderItems(insights?.topActions || [], (action) => `<strong>${escapeHtml(action.title)}</strong><br>${escapeHtml(action.reason)}`, "Refresh insights after creating a workspace.");
  const points = insights?.netPositionProjection?.points || [];
  const max = Math.max(1, ...points.map((point) => Math.abs(Number(point.netBase || 0))));
  document.querySelector("#netPositionGraph").innerHTML = points.map((point) => `<div class="bar-row"><span>${point.month}m</span><div class="bar"><span style="width:${Math.max(4, Math.round((Math.abs(point.netBase) / max) * 100))}%"></span></div><span>${money(point.netBase)}</span></div>`).join("");
  document.querySelector("#insightSummaries").innerHTML = insights ? renderItems([
    { label: "Actual vs planned", value: `${money(insights.actualVsPlanned.totalActualBase)} / ${money(insights.actualVsPlanned.totalPlannedBase)} ${insights.workspace.baseCurrency}` },
    { label: "Safety buffer", value: `${insights.safetyBufferSummary.status} (${insights.safetyBufferSummary.monthsCovered ?? "unknown"} months)` },
    { label: "Guidance", value: insights.debtVsInvestmentGuidance.recommendation }
  ], (item) => `<strong>${item.label}</strong><br>${escapeHtml(item.value)}`) : "";
}

function renderAdmin() {
  const admin = state.admin || {};
  document.querySelector("#adminOverview").innerHTML = admin.overview ? statCards([
    ["Active users", admin.overview.activeUsers],
    ["Joint accounts", admin.overview.jointWorkspaces],
    ["Failed reminders", admin.overview.failedReminders],
    ["Open support", admin.overview.openSupport],
    ["Failed FX", admin.overview.failedFx],
    ["Net base", money(admin.overview.netBase)]
  ]) : "";
  document.querySelector("#adminUsers").innerHTML = table(["Email", "Name", "Status", "Workspace"], admin.users || [], (user) => [user.email, user.displayName || "", user.status, user.activeJointWorkspaceId || ""]);
  document.querySelector("#adminJointAccounts").innerHTML = table(["Name", "Status", "Members", "Action"], admin.jointAccounts || [], (workspace) => [
    workspace.name,
    workspace.status,
    `${workspace.activeMembers}: ${workspace.members.map((member) => member.email).join(", ")}`,
    workspace.status === "ACTIVE" ? `<button class="danger" data-archive-workspace="${workspace.id}" data-workspace-name="${escapeHtml(workspace.name)}">Archive</button>` : ""
  ]);
  document.querySelectorAll("[data-archive-workspace]").forEach((button) => button.addEventListener("click", () => confirmArchive(button.dataset.archiveWorkspace, button.dataset.workspaceName)));
  document.querySelector("#adminReminders").innerHTML = table(["Run at", "Status", "Target", "Attempts", "Error"], admin.reminders || [], (job) => [dateText(job.runAt), job.status, job.targetType || "", job.attempts, job.lastError || ""]);
  document.querySelector("#adminSupport").innerHTML = table(["Subject", "User", "Status", "Priority", "Notes"], admin.support || [], (request) => [request.subject, request.userEmail || "", request.status, request.priority, request.noteCount]);
  document.querySelector("#adminFx").innerHTML = admin.fx ? table(["Pair", "Rate", "Effective"], admin.fx.latestRates || [], (rate) => [`${rate.baseCurrency}/${rate.quoteCurrency}`, rate.rate, dateText(rate.effectiveAt)]) + table(["Started", "Status", "Fetched", "Error"], admin.fx.refreshLogs || [], (log) => [dateText(log.startedAt), log.status, log.ratesFetched, log.errorMessage || ""]) : "";
  document.querySelector("#adminAuditLogs").innerHTML = table(["When", "Actor", "Entity", "Action"], admin.auditLogs || [], (log) => [dateText(log.createdAt), log.actorUserId || "system", `${log.entityType}:${log.entityId}`, log.action]);
  document.querySelector("#adminSettings").innerHTML = admin.settings ? renderItems(Object.entries(admin.settings).map(([label, value]) => ({ label, value: String(value) })), (item) => `<strong>${escapeHtml(item.label)}</strong><br>${escapeHtml(item.value)}`) : "";
}

function confirmArchive(workspaceId, workspaceName) {
  const required = `ARCHIVE ${workspaceName}`;
  document.querySelector("#confirmMessage").textContent = `Type "${required}" to archive this joint account.`;
  document.querySelector("#confirmInput").value = "";
  pendingConfirmation = async (confirmation) => {
    const result = await api(`/admin/joint-accounts/${workspaceId}/archive`, { method: "POST", body: { adminUserId: state.currentUser?.id, confirmation } });
    await refreshAdmin();
    log("Archived joint account", result);
  };
  document.querySelector("#confirmDialog").showModal();
}

async function api(path, options = {}) {
  const response = await fetch(`${API_BASE_URL}${path}`, { method: options.method || "GET", headers: options.body ? { "content-type": "application/json" } : undefined, body: options.body ? JSON.stringify(options.body) : undefined });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error?.message || "Request failed");
  return payload.data;
}

function onSubmit(selector, handler) {
  document.querySelector(selector).addEventListener("submit", (event) => {
    event.preventDefault();
    runAction(async () => handler(Object.fromEntries(new FormData(event.currentTarget))))();
  });
}
function runAction(action) { return async () => { try { await action(); render(); } catch (error) { log("Error", { message: error.message }); } }; }
function fillSelect(selector, records, selectedId) { const select = document.querySelector(selector); select.innerHTML = records.map((record) => `<option value="${record.id}">${escapeHtml(record.name)}</option>`).join(""); if (selectedId) select.value = selectedId; }
function loadState() { try { return JSON.parse(localStorage.getItem("wealthsync.thin.state")) || {}; } catch { return {}; } }
function saveState() { localStorage.setItem("wealthsync.thin.state", JSON.stringify(state)); }
function setDefaultDates() { const now = new Date(); document.querySelector("#cycleForm [name=startsAt]").value = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10); document.querySelector("#cycleForm [name=endsAt]").value = new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString().slice(0, 10); }
function requireUser() { if (!state.currentUser) throw new Error("Sign up or log in first."); }
function requireWorkspace() { requireUser(); if (!state.workspace) throw new Error("Create a joint workspace first."); }
function requireInvite() { if (!state.invite) throw new Error("Create an invite first."); }
function log(message, value) { const line = `[${new Date().toLocaleTimeString()}] ${message}${value ? `\n${JSON.stringify(value, null, 2)}` : ""}`; logEl.textContent = `${line}\n\n${logEl.textContent}`; }
function money(value) { return Number(value || 0).toFixed(2); }
function dateText(value) { return value ? new Date(value).toLocaleString() : ""; }
function statCards(items) { return items.map(([label, value]) => `<div class="stat-card">${escapeHtml(label)}<strong>${escapeHtml(value)}</strong></div>`).join(""); }
function renderItems(items, renderer, empty = "Nothing to show.") { return items.length ? items.map((item) => `<div class="item">${renderer(item)}</div>`).join("") : `<p>${empty}</p>`; }
function table(headers, rows, rowRenderer) { return `<table><thead><tr>${headers.map((head) => `<th>${escapeHtml(head)}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${rowRenderer(row).map((cell) => `<td>${cell}</td>`).join("")}</tr>`).join("") || `<tr><td colspan="${headers.length}">No records.</td></tr>`}</tbody></table>`; }
function debounce(fn, ms) { let timer; return () => { clearTimeout(timer); timer = setTimeout(fn, ms); }; }
function escapeHtml(value) { return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[char]); }
