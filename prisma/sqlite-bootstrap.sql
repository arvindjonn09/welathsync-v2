-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "email" TEXT NOT NULL,
    "emailVerifiedAt" DATETIME,
    "displayName" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "activeJointWorkspaceId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "AuthAccount" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "providerAccountId" TEXT NOT NULL,
    "passwordHash" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "AuthSession" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "expiresAt" DATETIME NOT NULL,
    "revokedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "Workspace" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "baseCurrency" TEXT NOT NULL,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "WorkspaceMember" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "joinedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leftAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "WorkspaceInvite" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "invitedByUserId" TEXT NOT NULL,
    "acceptedByUserId" TEXT,
    "expiresAt" DATETIME NOT NULL,
    "acceptedAt" DATETIME,
    "revokedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "Debt" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "ownerUserId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "visibilityScope" TEXT NOT NULL,
    "accessMode" TEXT NOT NULL DEFAULT 'OWNER_ONLY',
    "originalCurrency" TEXT NOT NULL,
    "baseCurrency" TEXT NOT NULL,
    "originalPrincipal" DECIMAL NOT NULL,
    "currentBalanceOriginal" DECIMAL NOT NULL,
    "currentBalanceBase" DECIMAL NOT NULL,
    "annualInterestRate" DECIMAL NOT NULL,
    "interestType" TEXT NOT NULL DEFAULT 'FIXED',
    "minimumPaymentOriginal" DECIMAL,
    "dueDayOfMonth" INTEGER,
    "nextDueDate" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "DebtCalculationResult" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "debtId" TEXT NOT NULL,
    "calculatedByUserId" TEXT,
    "inputSnapshot" JSONB NOT NULL,
    "monthsToPayoff" INTEGER NOT NULL,
    "totalInterestOriginal" DECIMAL NOT NULL,
    "totalInterestBase" DECIMAL NOT NULL,
    "payoffDate" DATETIME,
    "recommendedExtraOriginal" DECIMAL,
    "generatedSchedule" JSONB,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "DebtExtraPayment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "debtId" TEXT NOT NULL,
    "amountOriginal" DECIMAL NOT NULL,
    "amountBase" DECIMAL NOT NULL,
    "currency" TEXT NOT NULL,
    "scheduledFor" DATETIME NOT NULL,
    "note" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "PaymentCycle" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "startsAt" DATETIME NOT NULL,
    "endsAt" DATETIME NOT NULL,
    "dueAt" DATETIME,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "PaymentPlan" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "cycleId" TEXT NOT NULL,
    "debtId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "plannedAmountOriginal" DECIMAL NOT NULL,
    "plannedAmountBase" DECIMAL NOT NULL,
    "currency" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "PaymentContribution" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "paymentPlanId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "amountBase" DECIMAL NOT NULL,
    "percentShare" DECIMAL,
    "status" TEXT NOT NULL DEFAULT 'PLANNED',
    "paidAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "PaymentEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "cycleId" TEXT NOT NULL,
    "debtId" TEXT NOT NULL,
    "paymentPlanId" TEXT,
    "paidByUserId" TEXT,
    "amountOriginal" DECIMAL NOT NULL,
    "amountBase" DECIMAL NOT NULL,
    "currency" TEXT NOT NULL,
    "paidAt" DATETIME NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RECORDED',
    "externalRef" TEXT,
    "note" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "Investment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "ownerUserId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "visibilityScope" TEXT NOT NULL,
    "accessMode" TEXT NOT NULL DEFAULT 'OWNER_ONLY',
    "originalCurrency" TEXT NOT NULL,
    "baseCurrency" TEXT NOT NULL,
    "currentValueOriginal" DECIMAL NOT NULL,
    "currentValueBase" DECIMAL NOT NULL,
    "valueUpdatedAt" DATETIME NOT NULL,
    "staleAfterDays" INTEGER NOT NULL DEFAULT 30,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "InvestmentValueHistory" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "investmentId" TEXT NOT NULL,
    "valueOriginal" DECIMAL NOT NULL,
    "valueBase" DECIMAL NOT NULL,
    "originalCurrency" TEXT NOT NULL,
    "baseCurrency" TEXT NOT NULL,
    "recordedAt" DATETIME NOT NULL,
    "note" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "ReminderRule" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "debtId" TEXT,
    "investmentId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "channel" TEXT NOT NULL,
    "offsetDays" INTEGER NOT NULL,
    "nextRunAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "ReminderJob" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "ruleId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "runAt" DATETIME NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "ReminderDelivery" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "jobId" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "recipient" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "providerRef" TEXT,
    "errorMessage" TEXT,
    "sentAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "NotificationPreference" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "emailEnabled" BOOLEAN NOT NULL DEFAULT true,
    "inAppEnabled" BOOLEAN NOT NULL DEFAULT true,
    "smsEnabled" BOOLEAN NOT NULL DEFAULT false,
    "investmentStaleDays" INTEGER NOT NULL DEFAULT 30,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "ExchangeRate" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "provider" TEXT NOT NULL,
    "baseCurrency" TEXT NOT NULL,
    "quoteCurrency" TEXT NOT NULL,
    "rate" DECIMAL NOT NULL,
    "effectiveAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "ExchangeRateRefreshLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT,
    "provider" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "startedAt" DATETIME NOT NULL,
    "finishedAt" DATETIME,
    "ratesFetched" INTEGER NOT NULL DEFAULT 0,
    "errorMessage" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "SupportRequest" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT,
    "userId" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "priority" TEXT NOT NULL DEFAULT 'NORMAL',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "SupportNote" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "supportRequestId" TEXT NOT NULL,
    "authorUserId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "isInternal" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT,
    "actorUserId" TEXT,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "metadata" JSONB,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "User_activeJointWorkspaceId_idx" ON "User"("activeJointWorkspaceId");

-- CreateIndex
CREATE INDEX "AuthAccount_userId_idx" ON "AuthAccount"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "AuthAccount_provider_providerAccountId_key" ON "AuthAccount"("provider", "providerAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "AuthSession_tokenHash_key" ON "AuthSession"("tokenHash");

-- CreateIndex
CREATE INDEX "AuthSession_userId_status_idx" ON "AuthSession"("userId", "status");

-- CreateIndex
CREATE INDEX "AuthSession_expiresAt_idx" ON "AuthSession"("expiresAt");

-- CreateIndex
CREATE INDEX "Workspace_type_status_idx" ON "Workspace"("type", "status");

-- CreateIndex
CREATE INDEX "Workspace_createdByUserId_idx" ON "Workspace"("createdByUserId");

-- CreateIndex
CREATE INDEX "WorkspaceMember_userId_status_idx" ON "WorkspaceMember"("userId", "status");

-- CreateIndex
CREATE INDEX "WorkspaceMember_workspaceId_status_idx" ON "WorkspaceMember"("workspaceId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "WorkspaceMember_workspaceId_userId_key" ON "WorkspaceMember"("workspaceId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "WorkspaceInvite_tokenHash_key" ON "WorkspaceInvite"("tokenHash");

-- CreateIndex
CREATE INDEX "WorkspaceInvite_workspaceId_status_idx" ON "WorkspaceInvite"("workspaceId", "status");

-- CreateIndex
CREATE INDEX "WorkspaceInvite_email_status_idx" ON "WorkspaceInvite"("email", "status");

-- CreateIndex
CREATE INDEX "Debt_workspaceId_status_idx" ON "Debt"("workspaceId", "status");

-- CreateIndex
CREATE INDEX "Debt_ownerUserId_idx" ON "Debt"("ownerUserId");

-- CreateIndex
CREATE INDEX "Debt_visibilityScope_accessMode_idx" ON "Debt"("visibilityScope", "accessMode");

-- CreateIndex
CREATE INDEX "DebtCalculationResult_debtId_createdAt_idx" ON "DebtCalculationResult"("debtId", "createdAt");

-- CreateIndex
CREATE INDEX "DebtExtraPayment_debtId_scheduledFor_idx" ON "DebtExtraPayment"("debtId", "scheduledFor");

-- CreateIndex
CREATE INDEX "PaymentCycle_workspaceId_status_idx" ON "PaymentCycle"("workspaceId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentCycle_workspaceId_startsAt_endsAt_key" ON "PaymentCycle"("workspaceId", "startsAt", "endsAt");

-- CreateIndex
CREATE INDEX "PaymentPlan_workspaceId_status_idx" ON "PaymentPlan"("workspaceId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentPlan_cycleId_debtId_key" ON "PaymentPlan"("cycleId", "debtId");

-- CreateIndex
CREATE INDEX "PaymentContribution_userId_status_idx" ON "PaymentContribution"("userId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentContribution_paymentPlanId_userId_key" ON "PaymentContribution"("paymentPlanId", "userId");

-- CreateIndex
CREATE INDEX "PaymentEvent_workspaceId_paidAt_idx" ON "PaymentEvent"("workspaceId", "paidAt");

-- CreateIndex
CREATE INDEX "PaymentEvent_cycleId_status_idx" ON "PaymentEvent"("cycleId", "status");

-- CreateIndex
CREATE INDEX "PaymentEvent_debtId_idx" ON "PaymentEvent"("debtId");

-- CreateIndex
CREATE INDEX "Investment_workspaceId_status_idx" ON "Investment"("workspaceId", "status");

-- CreateIndex
CREATE INDEX "Investment_ownerUserId_idx" ON "Investment"("ownerUserId");

-- CreateIndex
CREATE INDEX "Investment_valueUpdatedAt_idx" ON "Investment"("valueUpdatedAt");

-- CreateIndex
CREATE INDEX "InvestmentValueHistory_investmentId_recordedAt_idx" ON "InvestmentValueHistory"("investmentId", "recordedAt");

-- CreateIndex
CREATE INDEX "ReminderRule_workspaceId_targetType_status_idx" ON "ReminderRule"("workspaceId", "targetType", "status");

-- CreateIndex
CREATE INDEX "ReminderRule_nextRunAt_idx" ON "ReminderRule"("nextRunAt");

-- CreateIndex
CREATE INDEX "ReminderJob_workspaceId_status_idx" ON "ReminderJob"("workspaceId", "status");

-- CreateIndex
CREATE INDEX "ReminderJob_runAt_status_idx" ON "ReminderJob"("runAt", "status");

-- CreateIndex
CREATE INDEX "ReminderDelivery_jobId_status_idx" ON "ReminderDelivery"("jobId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationPreference_userId_key" ON "NotificationPreference"("userId");

-- CreateIndex
CREATE INDEX "ExchangeRate_baseCurrency_quoteCurrency_effectiveAt_idx" ON "ExchangeRate"("baseCurrency", "quoteCurrency", "effectiveAt");

-- CreateIndex
CREATE UNIQUE INDEX "ExchangeRate_provider_baseCurrency_quoteCurrency_effectiveAt_key" ON "ExchangeRate"("provider", "baseCurrency", "quoteCurrency", "effectiveAt");

-- CreateIndex
CREATE INDEX "ExchangeRateRefreshLog_provider_startedAt_idx" ON "ExchangeRateRefreshLog"("provider", "startedAt");

-- CreateIndex
CREATE INDEX "ExchangeRateRefreshLog_workspaceId_idx" ON "ExchangeRateRefreshLog"("workspaceId");

-- CreateIndex
CREATE INDEX "SupportRequest_workspaceId_status_idx" ON "SupportRequest"("workspaceId", "status");

-- CreateIndex
CREATE INDEX "SupportRequest_userId_status_idx" ON "SupportRequest"("userId", "status");

-- CreateIndex
CREATE INDEX "SupportNote_supportRequestId_idx" ON "SupportNote"("supportRequestId");

-- CreateIndex
CREATE INDEX "AuditLog_workspaceId_createdAt_idx" ON "AuditLog"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_actorUserId_createdAt_idx" ON "AuditLog"("actorUserId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_entityType_entityId_idx" ON "AuditLog"("entityType", "entityId");

