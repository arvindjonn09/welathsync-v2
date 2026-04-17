import { ConflictError, ValidationError } from "./errors.mjs";
import { requirePositiveNumber, roundMoney } from "./validation.mjs";

export function createPaymentPlanningService({ store, permissions, currency, auditLog }) {
  async function createOrUpdatePlan({ actorUserId, cycleId, debtId, plannedAmountOriginal, contributions = [], status = "CONFIRMED" }) {
    const cycle = store.requireById("paymentCycles", cycleId, "PaymentCycle");
    const debt = permissions.assertDebtEditable(actorUserId, debtId);
    if (cycle.workspaceId !== debt.workspaceId) throw new ConflictError("Payment cycle and debt must belong to the same workspace.");
    const amountOriginal = requirePositiveNumber(plannedAmountOriginal, "plannedAmountOriginal");
    const amountBase = currency.convert(amountOriginal, debt.originalCurrency, debt.baseCurrency);
    const activeMembers = store.where("workspaceMembers", (member) => member.workspaceId === debt.workspaceId && member.status === "ACTIVE");
    const normalizedContributions = normalizeContributions(contributions, activeMembers, amountBase);
    const existing = store.first("paymentPlans", (plan) => plan.cycleId === cycleId && plan.debtId === debtId);
    const before = existing;
    return withTransaction(async (writer) => {
    const plan = existing
      ? await writer.update("paymentPlans", existing.id, { status, plannedAmountOriginal: amountOriginal, plannedAmountBase: amountBase, currency: debt.originalCurrency })
      : await writer.insert("paymentPlans", {
          workspaceId: debt.workspaceId,
          cycleId,
          debtId,
          status,
          plannedAmountOriginal: amountOriginal,
          plannedAmountBase: amountBase,
          currency: debt.originalCurrency
        }, "plan");
    const existingContributions = store.where("paymentContributions", (item) => item.paymentPlanId === plan.id);
    const incomingUserIds = new Set(normalizedContributions.map((item) => item.userId));
    for (const contribution of existingContributions) {
      if (!incomingUserIds.has(contribution.userId)) await writer.update("paymentContributions", contribution.id, { status: "WAIVED" });
    }
    const savedContributions = await Promise.all(normalizedContributions.map(async (contribution) => {
      const existingContribution = existingContributions.find((item) => item.userId === contribution.userId);
      return existingContribution
        ? await writer.update("paymentContributions", existingContribution.id, { ...contribution, status: "PLANNED" })
        : await writer.insert("paymentContributions", { paymentPlanId: plan.id, ...contribution, status: "PLANNED" }, "contribution");
    }));
    const after = { ...plan, contributions: savedContributions };
    await auditLog.record({ workspaceId: debt.workspaceId, actorUserId, action: existing ? "UPDATE" : "CREATE", entityType: "PaymentPlan", entityId: plan.id, before, after }, writer);
    return after;
    });
  }

  async function recordPayment({ actorUserId, paymentPlanId, paidByUserId = actorUserId, paidAt = store.now(), note }) {
    const plan = store.requireById("paymentPlans", paymentPlanId, "PaymentPlan");
    const debt = store.requireById("debts", plan.debtId, "Debt");
    permissions.assertDebtEditable(actorUserId, debt.id);
    return withTransaction(async (writer) => {
      const event = await writer.insert("paymentEvents", {
        workspaceId: plan.workspaceId,
        cycleId: plan.cycleId,
        debtId: plan.debtId,
        paymentPlanId,
        paidByUserId,
        amountOriginal: plan.plannedAmountOriginal,
        amountBase: plan.plannedAmountBase,
        currency: plan.currency,
        paidAt,
        status: "RECORDED",
        note
      }, "payment");
      await writer.update("paymentPlans", paymentPlanId, { status: "CONFIRMED" });
      await auditLog.record({ workspaceId: plan.workspaceId, actorUserId, action: "CREATE", entityType: "PaymentEvent", entityId: event.id, after: event }, writer);
      return event;
    });
  }

  function normalizeContributions(contributions, activeMembers, totalAmountBase) {
    if (activeMembers.length === 0) throw new ConflictError("Payment plans require at least one active workspace member.");
    if (contributions.length === 0) {
      const split = roundMoney(totalAmountBase / activeMembers.length);
      return activeMembers.map((member, index) => ({
        userId: member.userId,
        amountBase: index === activeMembers.length - 1 ? roundMoney(totalAmountBase - split * (activeMembers.length - 1)) : split,
        percentShare: roundMoney(100 / activeMembers.length)
      }));
    }
    const activeIds = new Set(activeMembers.map((member) => member.userId));
    let total = 0;
    const normalized = contributions.map((item) => {
      if (!activeIds.has(item.userId)) throw new ValidationError("Contribution user must be an active workspace member.");
      const amountBase = requirePositiveNumber(item.amountBase, "contribution.amountBase");
      total = roundMoney(total + amountBase);
      return { userId: item.userId, amountBase, percentShare: roundMoney((amountBase / totalAmountBase) * 100) };
    });
    if (Math.abs(total - totalAmountBase) > 0.01) throw new ValidationError("Contribution amounts must equal the planned base amount.");
    return normalized;
  }

  function withTransaction(callback) {
    return store.transaction ? store.transaction(callback) : callback(store);
  }

  return { createOrUpdatePlan, recordPayment };
}
