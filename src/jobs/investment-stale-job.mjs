import { addUtcDays, isSameUtcInstant, utcStartOfDay } from "../lib/time.mjs";

export async function runInvestmentStaleReminderJob({ store, auditLog, includeOptional15Day = true }) {
  let rulesCreated = 0;
  let jobsCreated = 0;
  const activeInvestments = store.where("investments", (investment) => investment.status === "ACTIVE");

  for (const investment of activeInvestments) {
    const staleDays = Number(investment.staleAfterDays || 30);
    const offsets = new Set([staleDays]);
    if (includeOptional15Day && staleDays <= 15) offsets.add(15);

    for (const offsetDays of offsets) {
      const runAt = addUtcDays(utcStartOfDay(investment.valueUpdatedAt), offsetDays);
      if (runAt > store.now()) continue;
      const ruleResult = await ensureInvestmentRule({ store, investment, offsetDays });
      if (ruleResult.created) rulesCreated += 1;
      const existing = store.first("reminderJobs", (job) =>
        job.ruleId === ruleResult.rule.id &&
        isSameUtcInstant(job.runAt, runAt) &&
        job.status !== "CANCELLED"
      );
      if (existing) continue;
      const dashboardJob = await store.insert("reminderJobs", {
        workspaceId: investment.workspaceId,
        ruleId: ruleResult.rule.id,
        status: "PENDING",
        runAt,
        attempts: 0
      }, "reminderjob");
      await store.insert("reminderDeliveries", {
        jobId: dashboardJob.id,
        channel: "IN_APP",
        recipient: investment.ownerUserId,
        status: "QUEUED"
      }, "delivery");
      await auditLog.record({
        workspaceId: investment.workspaceId,
        action: "CREATE",
        entityType: "ReminderJob",
        entityId: dashboardJob.id,
        after: dashboardJob,
        metadata: { source: "investment-stale-reminder-job", investmentId: investment.id, offsetDays, channel: "IN_APP" }
      });
      jobsCreated += 1;
    }
  }

  return { rulesCreated, jobsCreated };
}

async function ensureInvestmentRule({ store, investment, offsetDays }) {
  const existing = store.first("reminderRules", (rule) =>
    rule.workspaceId === investment.workspaceId &&
    rule.targetType === "INVESTMENT" &&
    rule.investmentId === investment.id &&
    rule.offsetDays === offsetDays &&
    rule.channel === "IN_APP" &&
    rule.status === "ACTIVE"
  );
  if (existing) return { rule: existing, created: false };
  const rule = await store.insert("reminderRules", {
    workspaceId: investment.workspaceId,
    targetType: "INVESTMENT",
    investmentId: investment.id,
    status: "ACTIVE",
    channel: "IN_APP",
    offsetDays,
    nextRunAt: addUtcDays(utcStartOfDay(investment.valueUpdatedAt), offsetDays)
  }, "rule");
  return { rule, created: true };
}
