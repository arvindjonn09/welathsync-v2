export function createRouteRegistry(services) {
  return {
    auth: {
      "POST /auth/users": (body) => services.auth.getOrCreateUser(body),
      "POST /auth/login": (body) => services.auth.login(body),
      "POST /auth/sessions": (body) => services.auth.createSession(body)
    },
    workspaces: {
      "POST /workspaces/joint": (body) => services.workspace.createJointWorkspace(body),
      "POST /workspaces/:workspaceId/invites": (body) => services.workspace.invitePartner(body),
      "POST /workspace-invites/accept": (body) => services.workspace.acceptInvite(body),
      "GET /workspaces/:workspaceId/members": (body) => services.workspace.listWorkspaceMembers(body)
    },
    debts: {
      "POST /debts": (body) => services.debts.addDebt(body),
      "PATCH /debts/:debtId": (body) => services.debts.updateDebt(body),
      "GET /workspaces/:workspaceId/debts": (body) => services.debts.listDebts(body),
      "POST /debts/:debtId/calculations": (body) => services.debtCalculations.calculateDebt(body)
    },
    paymentCycles: {
      "POST /payment-cycles": (body) => services.paymentCycles.createOrGetCycle(body),
      "GET /payment-cycles/:cycleId": (body) => services.paymentCycles.getCycle(body),
      "POST /payment-cycles/:cycleId/mark-paid": (body) => services.paymentCycles.markCyclePaid(body)
    },
    paymentPlanning: {
      "PUT /payment-plans": (body) => services.paymentPlanning.createOrUpdatePlan(body),
      "POST /payment-plans/:paymentPlanId/payments": (body) => services.paymentPlanning.recordPayment(body)
    },
    investments: {
      "POST /investments": (body) => services.investments.addInvestment(body),
      "PATCH /investments/:investmentId/value": (body) => services.investments.updateInvestmentValue(body),
      "GET /workspaces/:workspaceId/investments": (body) => services.investments.listInvestments(body)
    },
    support: {
      "POST /support/requests": (body) => services.support.createSupportRequest(body),
      "POST /support/requests/:supportRequestId/notes": (body) => services.support.addSupportNote(body)
    },
    insights: {
      "GET /workspaces/:workspaceId/insights": (body) => services.insights.getWorkspaceInsights(body)
    },
    admin: {
      "GET /admin/overview": (body) => services.admin.getOverview(body),
      "GET /admin/users": (body) => services.admin.searchUsers(body),
      "GET /admin/joint-accounts": (body) => services.admin.listJointAccounts(body),
      "POST /admin/joint-accounts/:workspaceId/archive": (body) => services.admin.archiveJointAccount(body),
      "GET /admin/reminders": (body) => services.admin.listReminderMonitor(body),
      "GET /admin/support": (body) => services.admin.listSupportInbox(body),
      "PATCH /admin/support/:supportRequestId/status": (body) => services.admin.updateSupportStatus(body),
      "GET /admin/fx": (body) => services.admin.getFxMonitor(body),
      "GET /admin/audit-logs": (body) => services.admin.listAuditLogs(body),
      "GET /admin/settings": (body) => services.admin.getSettings(body)
    }
  };
}
