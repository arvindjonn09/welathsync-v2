import { addUtcMonths, isSameUtcInstant, utcDateWithClampedDay, utcEndOfMonth, utcStartOfMonth } from "../lib/time.mjs";

export async function runPaymentCycleGenerationJob({ store, auditLog, monthsAhead = 1, dueDayByWorkspace = {} }) {
  const created = [];
  const existing = [];
  const activeWorkspaces = store.where("workspaces", (workspace) => workspace.status === "ACTIVE");
  const now = store.now();

  for (const workspace of activeWorkspaces) {
    for (let offset = 0; offset <= monthsAhead; offset += 1) {
      const startsAt = utcStartOfMonth(addUtcMonths(now, offset));
      const endsAt = utcEndOfMonth(startsAt);
      const current = store.first("paymentCycles", (cycle) =>
        cycle.workspaceId === workspace.id &&
        isSameUtcInstant(cycle.startsAt, startsAt) &&
        isSameUtcInstant(cycle.endsAt, endsAt)
      );
      if (current) {
        existing.push(current.id);
        continue;
      }
      const dueDay = dueDayByWorkspace[workspace.id] ?? inferWorkspaceDueDay(store, workspace.id) ?? endsAt.getUTCDate();
      const dueAt = utcDateWithClampedDay(startsAt, dueDay);
      const cycle = await store.insert("paymentCycles", {
        workspaceId: workspace.id,
        name: `${startsAt.toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" })}`,
        startsAt,
        endsAt,
        dueAt,
        status: "OPEN"
      }, "cycle");
      await auditLog.record({
        workspaceId: workspace.id,
        action: "CREATE",
        entityType: "PaymentCycle",
        entityId: cycle.id,
        after: cycle,
        metadata: { source: "payment-cycle-generation-job", dueDay }
      });
      created.push(cycle.id);
    }
  }

  return { created: created.length, existing: existing.length };
}

function inferWorkspaceDueDay(store, workspaceId) {
  const debt = store.first("debts", (item) => item.workspaceId === workspaceId && item.status === "ACTIVE" && item.dueDayOfMonth);
  return debt?.dueDayOfMonth;
}
