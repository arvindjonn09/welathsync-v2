import { createAuditLogService } from "./audit-log-service.mjs";
import { createAuthService } from "./auth-service.mjs";
import { createCurrencyConversionService } from "./currency-service.mjs";
import { createDebtCalculationService } from "./debt-calculation-service.mjs";
import { createDebtService } from "./debt-service.mjs";
import { createInvestmentService } from "./investment-service.mjs";
import { createInsightsService } from "./insights-service.mjs";
import { createAdminService } from "./admin-service.mjs";
import { createMemoryStore } from "./memory-store.mjs";
import { createPaymentCycleService } from "./payment-cycle-service.mjs";
import { createPaymentPlanningService } from "./payment-planning-service.mjs";
import { createPermissionService } from "./permissions.mjs";
import { createSupportService } from "./support-service.mjs";
import { createWorkspaceService } from "./workspace-service.mjs";
import { createPrismaStore } from "./prisma-store.mjs";
import { createJobRunner } from "../jobs/job-runner.mjs";
import { runDebtReminderSchedulingJob, runReminderDeliveryJob } from "../jobs/debt-reminder-job.mjs";
import { runFxRefreshJob } from "../jobs/fx-refresh-job.mjs";
import { runInvestmentStaleReminderJob } from "../jobs/investment-stale-job.mjs";
import { runPaymentCycleGenerationJob } from "../jobs/payment-cycle-generation-job.mjs";

export function createBackendApp({ store = createMemoryStore(), emailSender } = {}) {
  const auditLog = createAuditLogService(store);
  const permissions = createPermissionService(store);
  const auth = createAuthService(store, auditLog);
  const currency = createCurrencyConversionService(store, auditLog);
  const workspace = createWorkspaceService({ store, permissions, auditLog, auth, emailSender });
  const debts = createDebtService({ store, permissions, currency, auditLog });
  const debtCalculations = createDebtCalculationService({ store, permissions, auditLog, currency });
  const paymentCycles = createPaymentCycleService({ store, permissions, auditLog });
  const paymentPlanning = createPaymentPlanningService({ store, permissions, currency, auditLog });
  const investments = createInvestmentService({ store, permissions, currency, auditLog });
  const support = createSupportService({ store, permissions, auditLog });
  const insights = createInsightsService({ store, permissions });
  const admin = createAdminService({ store, auditLog });
  const jobRunner = createJobRunner({ store, auditLog });
  const jobs = {
    runner: jobRunner,
    paymentCycles: (options = {}) => jobRunner.runJob("payment-cycle-generation", () => runPaymentCycleGenerationJob({ store, auditLog, ...options })),
    debtReminders: (options = {}) => jobRunner.runJob("debt-reminder-scheduling", () => runDebtReminderSchedulingJob({ store, auditLog, ...options })),
    reminderDelivery: (options = {}) => jobRunner.runJob("reminder-delivery", () => runReminderDeliveryJob({ store, auditLog, ...options })),
    investmentStale: (options = {}) => jobRunner.runJob("investment-stale-reminder", () => runInvestmentStaleReminderJob({ store, auditLog, ...options })),
    fxRefresh: (options = {}) => jobRunner.runJob("fx-refresh", () => runFxRefreshJob({ store, auditLog, ...options }))
  };

  return {
    store,
    services: {
      auditLog,
      auth,
      permissions,
      currency,
      workspace,
      debts,
      debtCalculations,
      paymentCycles,
      paymentPlanning,
      investments,
      insights,
      admin,
      support,
      jobs
    }
  };
}

export async function createPersistentBackendApp({ emailSender } = {}) {
  const store = await createPrismaStore();
  return createBackendApp({ store, emailSender });
}
