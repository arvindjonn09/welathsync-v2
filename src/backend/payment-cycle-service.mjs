import { requireDateRange, requireString } from "./validation.mjs";

export function createPaymentCycleService({ store, permissions, auditLog }) {
  async function createOrGetCycle({ actorUserId, workspaceId, name, startsAt, endsAt, dueAt }) {
    permissions.assertWorkspaceMutable(actorUserId, workspaceId);
    const range = requireDateRange(startsAt, endsAt);
    const existing = store.first("paymentCycles", (cycle) =>
      cycle.workspaceId === workspaceId &&
      new Date(cycle.startsAt).getTime() === range.startsAt.getTime() &&
      new Date(cycle.endsAt).getTime() === range.endsAt.getTime()
    );
    if (existing) return existing;
    const cycle = await store.insert("paymentCycles", {
      workspaceId,
      name: requireString(name, "name"),
      startsAt: range.startsAt,
      endsAt: range.endsAt,
      dueAt,
      status: "OPEN"
    }, "cycle");
    await auditLog.record({ workspaceId, actorUserId, action: "CREATE", entityType: "PaymentCycle", entityId: cycle.id, after: cycle });
    return cycle;
  }

  function getCycle({ actorUserId, cycleId }) {
    const cycle = store.requireById("paymentCycles", cycleId, "PaymentCycle");
    permissions.assertWorkspaceReadable(actorUserId, cycle.workspaceId);
    return cycle;
  }

  async function markCyclePaid({ actorUserId, cycleId }) {
    const before = store.requireById("paymentCycles", cycleId, "PaymentCycle");
    permissions.assertWorkspaceMutable(actorUserId, before.workspaceId);
    return withTransaction(async (writer) => {
      const after = await writer.update("paymentCycles", cycleId, { status: "PAID" });
      await auditLog.record({ workspaceId: before.workspaceId, actorUserId, action: "PAYMENT_MARKED_PAID", entityType: "PaymentCycle", entityId: cycleId, before, after }, writer);
      return after;
    });
  }

  function withTransaction(callback) {
    return store.transaction ? store.transaction(callback) : callback(store);
  }

  return { createOrGetCycle, getCycle, markCyclePaid };
}
