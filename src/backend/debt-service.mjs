import { requireCurrency, requireEnum, requireNonNegativeNumber, requirePositiveNumber, requireString } from "./validation.mjs";

const DEBT_TYPES = ["CREDIT_CARD", "PERSONAL_LOAN", "HOME_LOAN", "STUDENT_LOAN", "AUTO_LOAN", "OTHER"];
const VISIBILITY = ["PERSONAL", "SHARED"];
const ACCESS = ["OWNER_ONLY", "UNLOCKED"];

export function createDebtService({ store, permissions, currency, auditLog }) {
  async function addDebt({ actorUserId, workspaceId, name, type, visibilityScope, accessMode = "OWNER_ONLY", originalCurrency, originalPrincipal, currentBalanceOriginal, annualInterestRate, minimumPaymentOriginal, dueDayOfMonth, nextDueDate }) {
    const { workspace } = permissions.assertWorkspaceMutable(actorUserId, workspaceId);
    const currencyCode = requireCurrency(originalCurrency, "originalCurrency");
    const balanceOriginal = requireNonNegativeNumber(currentBalanceOriginal, "currentBalanceOriginal");
    const debt = await store.insert("debts", {
      workspaceId,
      ownerUserId: actorUserId,
      name: requireString(name, "name"),
      type: requireEnum(type, "type", DEBT_TYPES),
      status: "ACTIVE",
      visibilityScope: requireEnum(visibilityScope, "visibilityScope", VISIBILITY),
      accessMode: requireEnum(accessMode, "accessMode", ACCESS),
      originalCurrency: currencyCode,
      baseCurrency: workspace.baseCurrency,
      originalPrincipal: requirePositiveNumber(originalPrincipal, "originalPrincipal"),
      currentBalanceOriginal: balanceOriginal,
      currentBalanceBase: currency.convert(balanceOriginal, currencyCode, workspace.baseCurrency),
      annualInterestRate: requireNonNegativeNumber(annualInterestRate, "annualInterestRate"),
      interestType: "FIXED",
      minimumPaymentOriginal: minimumPaymentOriginal === undefined ? undefined : requirePositiveNumber(minimumPaymentOriginal, "minimumPaymentOriginal"),
      dueDayOfMonth,
      nextDueDate
    }, "debt");
    await auditLog.record({ workspaceId, actorUserId, action: "CREATE", entityType: "Debt", entityId: debt.id, after: debt });
    return debt;
  }

  async function updateDebt({ actorUserId, debtId, patch }) {
    const before = permissions.assertDebtEditable(actorUserId, debtId);
    const allowed = {};
    if (patch.name !== undefined) allowed.name = requireString(patch.name, "name");
    if (patch.visibilityScope !== undefined) allowed.visibilityScope = requireEnum(patch.visibilityScope, "visibilityScope", VISIBILITY);
    if (patch.accessMode !== undefined) allowed.accessMode = requireEnum(patch.accessMode, "accessMode", ACCESS);
    if (patch.currentBalanceOriginal !== undefined) {
      allowed.currentBalanceOriginal = requireNonNegativeNumber(patch.currentBalanceOriginal, "currentBalanceOriginal");
      allowed.currentBalanceBase = currency.convert(allowed.currentBalanceOriginal, before.originalCurrency, before.baseCurrency);
    }
    if (patch.annualInterestRate !== undefined) allowed.annualInterestRate = requireNonNegativeNumber(patch.annualInterestRate, "annualInterestRate");
    if (patch.minimumPaymentOriginal !== undefined) allowed.minimumPaymentOriginal = requirePositiveNumber(patch.minimumPaymentOriginal, "minimumPaymentOriginal");
    const after = await store.update("debts", debtId, allowed);
    await auditLog.record({ workspaceId: before.workspaceId, actorUserId, action: "UPDATE", entityType: "Debt", entityId: debtId, before, after });
    return after;
  }

  function listDebts({ actorUserId, workspaceId }) {
    permissions.assertWorkspaceReadable(actorUserId, workspaceId);
    return store.where("debts", (debt) => debt.workspaceId === workspaceId && debt.status === "ACTIVE");
  }

  return { addDebt, updateDebt, listDebts };
}
