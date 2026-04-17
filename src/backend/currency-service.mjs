import { ConflictError } from "./errors.mjs";
import { requireCurrency, requirePositiveNumber, roundMoney } from "./validation.mjs";

export function createCurrencyConversionService(store, auditLog) {
  async function setRate({ provider = "MANUAL", baseCurrency, quoteCurrency, rate, effectiveAt = store.now() }) {
    const base = requireCurrency(baseCurrency, "baseCurrency");
    const quote = requireCurrency(quoteCurrency, "quoteCurrency");
    const numericRate = requirePositiveNumber(rate, "rate");
    const existing = store.first(
      "exchangeRates",
      (item) => item.provider === provider && item.baseCurrency === base && item.quoteCurrency === quote &&
        new Date(item.effectiveAt).getTime() === new Date(effectiveAt).getTime()
    );
    if (existing) return existing;
    const created = await store.insert("exchangeRates", {
      provider,
      baseCurrency: base,
      quoteCurrency: quote,
      rate: numericRate,
      effectiveAt
    }, "fx");
    await auditLog.record({
      action: "CREATE",
      entityType: "ExchangeRate",
      entityId: created.id,
      after: created,
      metadata: { provider, baseCurrency: base, quoteCurrency: quote }
    });
    return created;
  }

  function getLatestRate(fromCurrency, toCurrency) {
    const from = requireCurrency(fromCurrency, "fromCurrency");
    const to = requireCurrency(toCurrency, "toCurrency");
    if (from === to) return 1;
    const direct = store.where(
      "exchangeRates",
      (rate) => rate.baseCurrency === from && rate.quoteCurrency === to
    ).sort((a, b) => new Date(b.effectiveAt) - new Date(a.effectiveAt))[0];
    if (direct) return Number(direct.rate);
    const inverse = store.where(
      "exchangeRates",
      (rate) => rate.baseCurrency === to && rate.quoteCurrency === from
    ).sort((a, b) => new Date(b.effectiveAt) - new Date(a.effectiveAt))[0];
    if (inverse) return 1 / Number(inverse.rate);
    throw new ConflictError(`No exchange rate available for ${from} to ${to}.`);
  }

  function convert(amount, fromCurrency, toCurrency) {
    return roundMoney(Number(amount) * getLatestRate(fromCurrency, toCurrency));
  }

  return { setRate, getLatestRate, convert };
}
