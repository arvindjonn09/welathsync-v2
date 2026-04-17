import { readFileSync } from "node:fs";

const schema = readFileSync(new URL("../prisma/schema.prisma", import.meta.url), "utf8");
const rules = readFileSync(new URL("../src/domain/rules.ts", import.meta.url), "utf8");

const requiredModels = [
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
];

const requiredEnums = [
  "WorkspaceType",
  "WorkspaceStatus",
  "WorkspaceMemberStatus",
  "VisibilityScope",
  "AssetAccessMode",
  "DebtStatus",
  "PaymentCycleStatus",
  "PaymentPlanStatus",
  "InvestmentStatus",
  "ReminderJobStatus",
  "ExchangeRateRefreshStatus",
  "SupportRequestStatus",
  "AuditAction"
];

const requiredSchemaFragments = [
  "email                  String                   @unique",
  "activeJointWorkspaceId String?",
  "baseCurrency        String",
  "originalCurrency       String",
  "currentBalanceBase     Decimal",
  "PaymentPlan",
  "@@unique([cycleId, debtId])",
  "InvestmentValueHistory",
  "ExchangeRateRefreshLog"
];

const requiredRuleFragments = [
  "JOINT_WORKSPACE_ACTIVE_MEMBER_LIMIT = 2",
  "oneActiveJointWorkspace",
  "jointUsersSeeEverything",
  "paymentPlanningPerCycle",
  "workspaceCurrency"
];

const missing = [];

for (const model of requiredModels) {
  if (!schema.includes(`model ${model} `)) missing.push(`model ${model}`);
}

for (const enumName of requiredEnums) {
  if (!schema.includes(`enum ${enumName} `)) missing.push(`enum ${enumName}`);
}

for (const fragment of requiredSchemaFragments) {
  if (!schema.includes(fragment)) missing.push(`schema fragment: ${fragment}`);
}

for (const fragment of requiredRuleFragments) {
  if (!rules.includes(fragment)) missing.push(`rule fragment: ${fragment}`);
}

if (missing.length > 0) {
  console.error("Phase A verification failed. Missing:");
  for (const item of missing) console.error(`- ${item}`);
  process.exit(1);
}

console.log("Phase A verification passed.");
console.log(`Models checked: ${requiredModels.length}`);
console.log(`Enums checked: ${requiredEnums.length}`);
