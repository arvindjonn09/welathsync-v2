import { nextDailyIstRun } from "../lib/time.mjs";

export const PHASE_D_SCHEDULES = {
  paymentCycleGeneration: "hourly maintenance, idempotent",
  debtReminderScheduling: "daily before reminder delivery",
  reminderDelivery: "repeatable worker, safe to retry",
  investmentStaleReminder: "daily soft reminder check",
  fxRefresh: "daily morning IST"
};

export function nextMorningIst(from = new Date()) {
  return nextDailyIstRun(from, 9, 0);
}
