import { toUtcDate } from "../lib/time.mjs";

export async function runFxRefreshJob({ store, auditLog, rateProvider }) {
  const startedAt = toUtcDate(store.now(), "startedAt");
  const log = await store.insert("exchangeRateRefreshLogs", {
    provider: "MANUAL",
    status: "SUCCESS",
    startedAt,
    ratesFetched: 0
  }, "fxlog");

  try {
    const workspaceCurrencies = new Set(store.where("workspaces", (workspace) => workspace.status === "ACTIVE").map((workspace) => workspace.baseCurrency));
    const pairs = requiredPairs(store, workspaceCurrencies);
    const fetched = [];
    for (const pair of pairs) {
      const rate = await rateProvider(pair);
      if (!Number.isFinite(Number(rate)) || Number(rate) <= 0) throw new Error(`Invalid FX rate for ${pair.baseCurrency}/${pair.quoteCurrency}`);
      const rateRecord = await store.insert("exchangeRates", {
        provider: "MANUAL",
        baseCurrency: pair.baseCurrency,
        quoteCurrency: pair.quoteCurrency,
        rate: Number(rate),
        effectiveAt: startedAt
      }, "fx");
      fetched.push(rateRecord);
    }
    const recalculated = await recalculateBaseValues({ store, auditLog });
    const updatedLog = await store.update("exchangeRateRefreshLogs", log.id, {
      status: "SUCCESS",
      finishedAt: store.now(),
      ratesFetched: fetched.length
    });
    await auditLog.record({
      action: "UPDATE",
      entityType: "ExchangeRateRefreshLog",
      entityId: log.id,
      after: updatedLog,
      metadata: { source: "fx-refresh-job", recalculated }
    });
    return { ratesFetched: fetched.length, recalculated };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    await store.update("exchangeRateRefreshLogs", log.id, {
      status: "FAILED",
      finishedAt: store.now(),
      errorMessage
    });
    await auditLog.record({
      action: "UPDATE",
      entityType: "ExchangeRateRefreshLog",
      entityId: log.id,
      metadata: { source: "fx-refresh-job", status: "FAILED", errorMessage }
    });
    return { ratesFetched: 0, recalculated: 0, failed: true, errorMessage };
  }
}

function requiredPairs(store, workspaceCurrencies) {
  const pairs = new Map();
  for (const debt of store.where("debts", (item) => item.status === "ACTIVE")) {
    if (debt.originalCurrency !== debt.baseCurrency) pairs.set(`${debt.originalCurrency}:${debt.baseCurrency}`, { baseCurrency: debt.originalCurrency, quoteCurrency: debt.baseCurrency });
  }
  for (const investment of store.where("investments", (item) => item.status === "ACTIVE")) {
    if (investment.originalCurrency !== investment.baseCurrency) pairs.set(`${investment.originalCurrency}:${investment.baseCurrency}`, { baseCurrency: investment.originalCurrency, quoteCurrency: investment.baseCurrency });
  }
  for (const currency of workspaceCurrencies) {
    if (currency !== "USD") pairs.set(`USD:${currency}`, { baseCurrency: "USD", quoteCurrency: currency });
  }
  return [...pairs.values()];
}

async function recalculateBaseValues({ store, auditLog }) {
  let count = 0;
  for (const debt of store.where("debts", (item) => item.status === "ACTIVE")) {
    const base = convertWithLatestRate(store, debt.currentBalanceOriginal, debt.originalCurrency, debt.baseCurrency);
    if (base !== Number(debt.currentBalanceBase)) {
      const after = await store.update("debts", debt.id, { currentBalanceBase: base });
      await auditLog.record({ workspaceId: debt.workspaceId, action: "UPDATE", entityType: "Debt", entityId: debt.id, before: debt, after, metadata: { source: "fx-refresh-job" } });
      count += 1;
    }
  }
  for (const investment of store.where("investments", (item) => item.status === "ACTIVE")) {
    const base = convertWithLatestRate(store, investment.currentValueOriginal, investment.originalCurrency, investment.baseCurrency);
    if (base !== Number(investment.currentValueBase)) {
      const after = await store.update("investments", investment.id, { currentValueBase: base });
      await auditLog.record({ workspaceId: investment.workspaceId, action: "UPDATE", entityType: "Investment", entityId: investment.id, before: investment, after, metadata: { source: "fx-refresh-job" } });
      count += 1;
    }
  }
  return count;
}

function convertWithLatestRate(store, amount, fromCurrency, toCurrency) {
  if (fromCurrency === toCurrency) return roundMoney(amount);
  const direct = store.where("exchangeRates", (rate) => rate.baseCurrency === fromCurrency && rate.quoteCurrency === toCurrency)
    .sort((a, b) => new Date(b.effectiveAt) - new Date(a.effectiveAt))[0];
  if (direct) return roundMoney(Number(amount) * Number(direct.rate));
  const inverse = store.where("exchangeRates", (rate) => rate.baseCurrency === toCurrency && rate.quoteCurrency === fromCurrency)
    .sort((a, b) => new Date(b.effectiveAt) - new Date(a.effectiveAt))[0];
  if (inverse) return roundMoney(Number(amount) / Number(inverse.rate));
  throw new Error(`No FX rate for ${fromCurrency}/${toCurrency}`);
}

function roundMoney(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}
