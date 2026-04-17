export const JOINT_WORKSPACE_ACTIVE_MEMBER_LIMIT = 2;

export const REQUIRED_PHASE_A_MODELS = [
  "User",
  "AuthAccount",
  "AuthSession",
  "Workspace",
  "WorkspaceMember",
  "WorkspaceInvite",
  "Debt",
  "DebtCalculationResult",
  "DebtExtraPayment",
  "PaymentCycle",
  "PaymentPlan",
  "PaymentContribution",
  "PaymentEvent",
  "Investment",
  "InvestmentValueHistory",
  "ReminderRule",
  "ReminderJob",
  "ReminderDelivery",
  "NotificationPreference",
  "ExchangeRate",
  "ExchangeRateRefreshLog",
  "SupportRequest",
  "SupportNote",
  "AuditLog"
] as const;

export const DOMAIN_INVARIANTS = {
  oneEmailPerUser: "User.email is globally unique.",
  oneActiveJointWorkspace:
    "User.activeJointWorkspaceId points at the single active joint workspace; services must reject a second active joint workspace.",
  jointWorkspaceMaxUsers:
    "WorkspaceMember allows multiple statuses; services must keep active JOINT memberships at or below two.",
  jointUsersSeeEverything:
    "Active members of a JOINT workspace can read all workspace debts, investments, cycles, plans, reminders, support, and audit records.",
  sharedEditableByBoth:
    "VisibilityScope.SHARED records are editable by both active joint members.",
  personalEditableByOwnerUnlessUnlocked:
    "VisibilityScope.PERSONAL records are editable by ownerUserId unless AssetAccessMode.UNLOCKED is set.",
  paymentPlanningPerCycle:
    "PaymentPlan belongs to PaymentCycle and Debt; no persistent payment split is stored on Debt.",
  currencyStorage:
    "Debts and investments store originalCurrency and baseCurrency plus original and base values.",
  workspaceCurrency:
    "Workspace.baseCurrency is the reporting currency for totals, graphs, and projections."
} as const;
