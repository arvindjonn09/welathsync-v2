export function createRepeatingScheduler({ logger = console } = {}) {
  const tasks = [];
  const timers = [];

  function register({ name, everyMs, run }) {
    tasks.push({ name, everyMs, run });
  }

  function start() {
    for (const task of tasks) {
      const timer = setInterval(async () => {
        try {
          await task.run();
        } catch (error) {
          logger.error?.(`Scheduled job failed: ${task.name}`, error);
        }
      }, task.everyMs);
      timers.push(timer);
    }
  }

  function stop() {
    for (const timer of timers) clearInterval(timer);
    timers.length = 0;
  }

  return { register, start, stop };
}

export function registerPhaseDJobs({ scheduler, jobs }) {
  scheduler.register({
    name: "payment-cycle-generation",
    everyMs: 1000 * 60 * 60,
    run: () => jobs.paymentCycles()
  });
  scheduler.register({
    name: "debt-reminder-scheduling",
    everyMs: 1000 * 60 * 60 * 24,
    run: () => jobs.debtReminders()
  });
  scheduler.register({
    name: "reminder-delivery",
    everyMs: 1000 * 60 * 15,
    run: () => jobs.reminderDelivery()
  });
  scheduler.register({
    name: "investment-stale-reminder",
    everyMs: 1000 * 60 * 60 * 24,
    run: () => jobs.investmentStale()
  });
  scheduler.register({
    name: "fx-refresh",
    everyMs: 1000 * 60 * 60 * 24,
    run: () => jobs.fxRefresh()
  });
}
