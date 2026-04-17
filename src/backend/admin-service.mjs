import { ConflictError, ValidationError } from "./errors.mjs";
import { requireString } from "./validation.mjs";

export function createAdminService({ store, auditLog }) {
  function getOverview() {
    const activeUsers = store.where("users", (user) => user.status === "ACTIVE").length;
    const jointWorkspaces = store.where("workspaces", (workspace) => workspace.type === "JOINT").length;
    const failedReminders = store.where("reminderJobs", (job) => job.status === "FAILED").length;
    const openSupport = store.where("supportRequests", (request) => ["OPEN", "IN_PROGRESS"].includes(request.status)).length;
    const failedFx = store.where("exchangeRateRefreshLogs", (log) => log.status === "FAILED").length;
    const activeDebtBase = sum(store.where("debts", (debt) => debt.status === "ACTIVE").map((debt) => debt.currentBalanceBase));
    const activeInvestmentBase = sum(store.where("investments", (investment) => investment.status === "ACTIVE").map((investment) => investment.currentValueBase));
    return {
      activeUsers,
      jointWorkspaces,
      failedReminders,
      openSupport,
      failedFx,
      activeDebtBase,
      activeInvestmentBase,
      netBase: roundMoney(activeInvestmentBase - activeDebtBase)
    };
  }

  function searchUsers({ query = "", status } = {}) {
    const normalized = String(query).trim().toLowerCase();
    return store.where("users", (user) => {
      const matchesQuery = !normalized || user.email.toLowerCase().includes(normalized) || String(user.displayName || "").toLowerCase().includes(normalized);
      const matchesStatus = !status || user.status === status;
      return matchesQuery && matchesStatus;
    }).map((user) => ({
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      status: user.status,
      activeJointWorkspaceId: user.activeJointWorkspaceId,
      createdAt: user.createdAt
    }));
  }

  function listJointAccounts({ query = "", status } = {}) {
    const normalized = String(query).trim().toLowerCase();
    return store.where("workspaces", (workspace) => {
      const matchesType = workspace.type === "JOINT";
      const matchesStatus = !status || workspace.status === status;
      const matchesQuery = !normalized || workspace.name.toLowerCase().includes(normalized);
      return matchesType && matchesStatus && matchesQuery;
    }).map((workspace) => {
      const members = store.where("workspaceMembers", (member) => member.workspaceId === workspace.id && member.status === "ACTIVE")
        .map((member) => store.findById("users", member.userId))
        .filter(Boolean)
        .map((user) => ({ id: user.id, email: user.email, displayName: user.displayName }));
      return {
        id: workspace.id,
        name: workspace.name,
        status: workspace.status,
        baseCurrency: workspace.baseCurrency,
        activeMembers: members.length,
        members,
        createdAt: workspace.createdAt
      };
    });
  }

  async function archiveJointAccount({ adminUserId, workspaceId, confirmation }) {
    const workspace = store.requireById("workspaces", workspaceId, "Workspace");
    if (workspace.type !== "JOINT") throw new ConflictError("Only joint accounts can be archived here.");
    if (confirmation !== `ARCHIVE ${workspace.name}`) {
      throw new ValidationError(`Confirmation must exactly match: ARCHIVE ${workspace.name}`);
    }
    const before = workspace;
    const after = await store.update("workspaces", workspaceId, { status: "ARCHIVED" });
    await auditLog.record({
      workspaceId,
      actorUserId: adminUserId,
      action: "UPDATE",
      entityType: "Workspace",
      entityId: workspaceId,
      before,
      after,
      metadata: { source: "admin", action: "archive-joint-account" }
    });
    return after;
  }

  function listReminderMonitor({ status } = {}) {
    return store.where("reminderJobs", (job) => !status || job.status === status)
      .sort((a, b) => new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt))
      .map((job) => {
        const rule = store.findById("reminderRules", job.ruleId);
        return {
          id: job.id,
          workspaceId: job.workspaceId,
          status: job.status,
          targetType: rule?.targetType,
          channel: rule?.channel,
          runAt: job.runAt,
          attempts: job.attempts,
          lastError: job.lastError
        };
      });
  }

  function listSupportInbox({ status } = {}) {
    return store.where("supportRequests", (request) => !status || request.status === status)
      .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
      .map((request) => {
        const user = store.findById("users", request.userId);
        return {
          id: request.id,
          workspaceId: request.workspaceId,
          userEmail: user?.email,
          subject: request.subject,
          status: request.status,
          priority: request.priority,
          createdAt: request.createdAt,
          noteCount: store.where("supportNotes", (note) => note.supportRequestId === request.id).length
        };
      });
  }

  async function updateSupportStatus({ adminUserId, supportRequestId, status }) {
    const request = store.requireById("supportRequests", supportRequestId, "SupportRequest");
    const allowed = ["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"];
    if (!allowed.includes(status)) throw new ValidationError(`status must be one of: ${allowed.join(", ")}`);
    const after = await store.update("supportRequests", supportRequestId, { status });
    await auditLog.record({
      workspaceId: request.workspaceId,
      actorUserId: adminUserId,
      action: "UPDATE",
      entityType: "SupportRequest",
      entityId: supportRequestId,
      before: request,
      after,
      metadata: { source: "admin", action: "update-support-status" }
    });
    return after;
  }

  function getFxMonitor() {
    const latestRates = latestByPair(store.where("exchangeRates", () => true));
    return {
      latestRates,
      refreshLogs: store.where("exchangeRateRefreshLogs", () => true)
        .sort((a, b) => new Date(b.startedAt) - new Date(a.startedAt))
        .slice(0, 25)
    };
  }

  function listAuditLogs({ entityType, actorUserId, limit = 100 } = {}) {
    return store.where("auditLogs", (log) =>
      (!entityType || log.entityType === entityType) &&
      (!actorUserId || log.actorUserId === actorUserId)
    ).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, Number(limit));
  }

  function getSettings() {
    return {
      financeDetailsDefault: "limited",
      riskyActionConfirmation: "required",
      schedulerAutoStart: false,
      supportChannel: "email"
    };
  }

  return {
    getOverview,
    searchUsers,
    listJointAccounts,
    archiveJointAccount,
    listReminderMonitor,
    listSupportInbox,
    updateSupportStatus,
    getFxMonitor,
    listAuditLogs,
    getSettings
  };
}

function latestByPair(rates) {
  const map = new Map();
  for (const rate of rates) {
    const key = `${rate.baseCurrency}/${rate.quoteCurrency}`;
    const existing = map.get(key);
    if (!existing || new Date(rate.effectiveAt) > new Date(existing.effectiveAt)) map.set(key, rate);
  }
  return [...map.values()].sort((a, b) => `${a.baseCurrency}/${a.quoteCurrency}`.localeCompare(`${b.baseCurrency}/${b.quoteCurrency}`));
}

function sum(values) {
  return roundMoney(values.reduce((total, value) => total + Number(value || 0), 0));
}

function roundMoney(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}
