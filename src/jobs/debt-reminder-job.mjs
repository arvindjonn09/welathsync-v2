import { addUtcDays, isSameUtcInstant, isWithinUtcDayRange, utcStartOfDay } from "../lib/time.mjs";

const DEBT_OFFSETS = [7, 3, 0];

export async function runDebtReminderSchedulingJob({ store, auditLog }) {
  let rulesCreated = 0;
  let jobsCreated = 0;
  let jobsCancelled = 0;

  const activeDebts = store.where("debts", (debt) => debt.status === "ACTIVE" && debt.nextDueDate);
  for (const debt of activeDebts) {
    const dueDate = utcStartOfDay(debt.nextDueDate);
    const cycle = findCycleForDate(store, debt.workspaceId, dueDate);
    const isPaid = cycle?.status === "PAID";
    if (isPaid) {
      jobsCancelled += await cancelPendingDebtJobs(store, debt, dueDate);
      continue;
    }

    for (const offsetDays of DEBT_OFFSETS) {
      const ruleResult = await ensureReminderRule({ store, debt, offsetDays, targetType: "DEBT" });
      if (ruleResult.created) rulesCreated += 1;
      const runAt = addUtcDays(dueDate, -offsetDays);
      const existing = store.first("reminderJobs", (job) =>
        job.ruleId === ruleResult.rule.id &&
        isSameUtcInstant(job.runAt, runAt) &&
        job.status !== "CANCELLED"
      );
      if (existing) continue;
      const job = await store.insert("reminderJobs", {
        workspaceId: debt.workspaceId,
        ruleId: ruleResult.rule.id,
        status: "PENDING",
        runAt,
        attempts: 0
      }, "reminderjob");
      await auditLog.record({
        workspaceId: debt.workspaceId,
        action: "CREATE",
        entityType: "ReminderJob",
        entityId: job.id,
        after: job,
        metadata: { source: "debt-reminder-scheduling-job", debtId: debt.id, offsetDays, cycleId: cycle?.id }
      });
      jobsCreated += 1;
    }
  }

  return { rulesCreated, jobsCreated, jobsCancelled };
}

export async function runReminderDeliveryJob({ store, auditLog, reminderSender, maxAttempts = 3 }) {
  let sent = 0;
  let failed = 0;
  let skipped = 0;
  const dueJobs = store.where("reminderJobs", (job) =>
    ["PENDING", "FAILED"].includes(job.status) &&
    new Date(job.runAt) <= store.now() &&
    Number(job.attempts || 0) < maxAttempts
  );

  for (const job of dueJobs) {
    const existingSent = store.first("reminderDeliveries", (delivery) => delivery.jobId === job.id && delivery.status === "SENT");
    if (existingSent) {
      await store.update("reminderJobs", job.id, { status: "SENT" });
      skipped += 1;
      continue;
    }
    const rule = store.requireById("reminderRules", job.ruleId, "ReminderRule");
    const message = buildReminderMessage(store, rule, job);
    const recipients = workspaceRecipients(store, job.workspaceId);
    let currentAttemptFailed = false;
    for (const recipient of recipients) {
      const delivery = await store.insert("reminderDeliveries", {
        jobId: job.id,
        channel: rule.channel,
        recipient: recipient.email,
        status: "QUEUED"
      }, "delivery");
      try {
        if (reminderSender) await reminderSender({ to: recipient.email, message, job, rule });
        await store.update("reminderDeliveries", delivery.id, { status: "SENT", sentAt: store.now(), providerRef: `local:${job.id}:${recipient.id}` });
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        await store.update("reminderDeliveries", delivery.id, { status: "FAILED", errorMessage });
        await store.update("reminderJobs", job.id, { status: "FAILED", attempts: Number(job.attempts || 0) + 1, lastError: errorMessage });
        await auditLog.record({
          workspaceId: job.workspaceId,
          action: "UPDATE",
          entityType: "ReminderJob",
          entityId: job.id,
          metadata: { source: "reminder-delivery-job", status: "FAILED", errorMessage }
        });
        failed += 1;
        currentAttemptFailed = true;
      }
    }
    if (!currentAttemptFailed) {
      await store.update("reminderJobs", job.id, { status: "SENT", attempts: Number(job.attempts || 0) + 1, lastError: undefined });
      await auditLog.record({
        workspaceId: job.workspaceId,
        action: "UPDATE",
        entityType: "ReminderJob",
        entityId: job.id,
        metadata: { source: "reminder-delivery-job", status: "SENT", message }
      });
      sent += 1;
    }
  }

  return { sent, failed, skipped };
}

function buildReminderMessage(store, rule, job) {
  if (rule.targetType === "INVESTMENT") {
    const investment = store.findById("investments", rule.investmentId);
    return `Soft reminder: ${investment?.name ?? "Investment"} value may be stale. Update it when convenient.`;
  }
  const debt = store.findById("debts", rule.debtId);
  const dueDate = debt?.nextDueDate ? utcStartOfDay(debt.nextDueDate) : utcStartOfDay(job.runAt);
  const cycle = debt ? findCycleForDate(store, debt.workspaceId, dueDate) : undefined;
  const planState = debt && cycle ? debtPlanState(store, debt, cycle) : "not planned";
  const dueText = rule.offsetDays === 0 ? "due today" : `due in ${rule.offsetDays} days`;
  const unpaidText = rule.offsetDays === 0 && cycle?.status !== "PAID" ? " It is not marked paid yet." : "";
  return `${debt?.name ?? "Debt"} is ${dueText}; payment is ${planState}.${unpaidText}`;
}

function debtPlanState(store, debt, cycle) {
  const plan = store.first("paymentPlans", (item) => item.cycleId === cycle.id && item.debtId === debt.id && item.status !== "CANCELLED");
  if (!plan) return "not planned";
  const minimum = Number(debt.minimumPaymentOriginal || 0);
  if (minimum > 0 && Number(plan.plannedAmountOriginal) < minimum) return "partially planned";
  return "fully planned";
}

async function ensureReminderRule({ store, debt, offsetDays, targetType }) {
  const existing = store.first("reminderRules", (rule) =>
    rule.workspaceId === debt.workspaceId &&
    rule.targetType === targetType &&
    rule.debtId === debt.id &&
    rule.offsetDays === offsetDays &&
    rule.channel === "EMAIL" &&
    rule.status === "ACTIVE"
  );
  if (existing) return { rule: existing, created: false };
  const rule = await store.insert("reminderRules", {
    workspaceId: debt.workspaceId,
    targetType,
    debtId: debt.id,
    status: "ACTIVE",
    channel: "EMAIL",
    offsetDays,
    nextRunAt: debt.nextDueDate ? addUtcDays(utcStartOfDay(debt.nextDueDate), -offsetDays) : undefined
  }, "rule");
  return { rule, created: true };
}

async function cancelPendingDebtJobs(store, debt, dueDate) {
  let cancelled = 0;
  const rules = store.where("reminderRules", (rule) => rule.targetType === "DEBT" && rule.debtId === debt.id);
  for (const rule of rules) {
    const runAts = DEBT_OFFSETS.map((offset) => addUtcDays(dueDate, -offset).getTime());
    const jobs = store.where("reminderJobs", (job) =>
      job.ruleId === rule.id &&
      job.status === "PENDING" &&
      runAts.includes(utcStartOfDay(job.runAt).getTime())
    );
    for (const job of jobs) {
      await store.update("reminderJobs", job.id, { status: "CANCELLED" });
      cancelled += 1;
    }
  }
  return cancelled;
}

function findCycleForDate(store, workspaceId, date) {
  return store.first("paymentCycles", (cycle) =>
    cycle.workspaceId === workspaceId &&
    isWithinUtcDayRange(date, cycle.startsAt, cycle.endsAt)
  );
}

function workspaceRecipients(store, workspaceId) {
  return store.where("workspaceMembers", (member) => member.workspaceId === workspaceId && member.status === "ACTIVE")
    .map((member) => store.findById("users", member.userId))
    .filter(Boolean);
}
