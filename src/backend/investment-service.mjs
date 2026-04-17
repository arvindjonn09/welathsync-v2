import { requireCurrency, requireEnum, requireNonNegativeNumber, requirePositiveNumber, requireString } from "./validation.mjs";

const INVESTMENT_TYPES = ["CASH", "STOCK", "ETF", "MANAGED_FUND", "CRYPTO", "PROPERTY", "RETIREMENT", "OTHER"];
const VISIBILITY = ["PERSONAL", "SHARED"];
const ACCESS = ["OWNER_ONLY", "UNLOCKED"];

export function createInvestmentService({ store, permissions, currency, auditLog }) {
  async function addInvestment({ actorUserId, workspaceId, name, type, visibilityScope, accessMode = "OWNER_ONLY", originalCurrency, currentValueOriginal, staleAfterDays = 30 }) {
    const { workspace } = permissions.assertWorkspaceMutable(actorUserId, workspaceId);
    const currencyCode = requireCurrency(originalCurrency, "originalCurrency");
    const valueOriginal = requireNonNegativeNumber(currentValueOriginal, "currentValueOriginal");
    const investment = await store.insert("investments", {
      workspaceId,
      ownerUserId: actorUserId,
      name: requireString(name, "name"),
      type: requireEnum(type, "type", INVESTMENT_TYPES),
      status: "ACTIVE",
      visibilityScope: requireEnum(visibilityScope, "visibilityScope", VISIBILITY),
      accessMode: requireEnum(accessMode, "accessMode", ACCESS),
      originalCurrency: currencyCode,
      baseCurrency: workspace.baseCurrency,
      currentValueOriginal: valueOriginal,
      currentValueBase: currency.convert(valueOriginal, currencyCode, workspace.baseCurrency),
      valueUpdatedAt: store.now(),
      staleAfterDays
    }, "investment");
    const history = await store.insert("investmentValueHistory", {
      investmentId: investment.id,
      valueOriginal,
      valueBase: investment.currentValueBase,
      originalCurrency: currencyCode,
      baseCurrency: workspace.baseCurrency,
      recordedAt: investment.valueUpdatedAt,
      note: "Initial value"
    }, "value");
    await auditLog.record({ workspaceId, actorUserId, action: "CREATE", entityType: "Investment", entityId: investment.id, after: { investment, history } });
    return investment;
  }

  async function updateInvestmentValue({ actorUserId, investmentId, currentValueOriginal, note }) {
    const before = permissions.assertInvestmentEditable(actorUserId, investmentId);
    const valueOriginal = requireNonNegativeNumber(currentValueOriginal, "currentValueOriginal");
    const valueBase = currency.convert(valueOriginal, before.originalCurrency, before.baseCurrency);
    const after = await store.update("investments", investmentId, {
      currentValueOriginal: valueOriginal,
      currentValueBase: valueBase,
      valueUpdatedAt: store.now()
    });
    const history = await store.insert("investmentValueHistory", {
      investmentId,
      valueOriginal,
      valueBase,
      originalCurrency: before.originalCurrency,
      baseCurrency: before.baseCurrency,
      recordedAt: after.valueUpdatedAt,
      note
    }, "value");
    await auditLog.record({ workspaceId: before.workspaceId, actorUserId, action: "UPDATE", entityType: "Investment", entityId: investmentId, before, after: { ...after, latestHistory: history } });
    return after;
  }

  function listInvestments({ actorUserId, workspaceId }) {
    permissions.assertWorkspaceReadable(actorUserId, workspaceId);
    return store.where("investments", (investment) => investment.workspaceId === workspaceId && investment.status === "ACTIVE");
  }

  return { addInvestment, updateInvestmentValue, listInvestments };
}
