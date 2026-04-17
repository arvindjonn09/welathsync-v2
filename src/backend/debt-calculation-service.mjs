import { requirePositiveNumber, roundMoney } from "./validation.mjs";

export function createDebtCalculationService({ store, permissions, auditLog, currency }) {
  async function calculateDebt({ actorUserId, debtId, monthlyPaymentOriginal, extraPaymentOriginal = 0 }) {
    const debt = store.requireById("debts", debtId, "Debt");
    permissions.assertAssetReadable(actorUserId, debt);
    const monthlyPayment = requirePositiveNumber(monthlyPaymentOriginal, "monthlyPaymentOriginal") + Number(extraPaymentOriginal || 0);
    let balance = Number(debt.currentBalanceOriginal);
    const monthlyRate = Number(debt.annualInterestRate) / 100 / 12;
    let totalInterest = 0;
    let months = 0;
    const schedule = [];
    while (balance > 0 && months < 600) {
      const interest = roundMoney(balance * monthlyRate);
      const principal = Math.min(balance + interest, monthlyPayment) - interest;
      if (principal <= 0) break;
      balance = roundMoney(balance + interest - monthlyPayment);
      if (balance < 0) balance = 0;
      totalInterest = roundMoney(totalInterest + interest);
      months += 1;
      if (schedule.length < 24) schedule.push({ month: months, interest, principal: roundMoney(principal), remainingBalance: balance });
    }
    const payoffDate = new Date(store.now());
    payoffDate.setMonth(payoffDate.getMonth() + months);
    const result = await store.insert("debtCalculationResults", {
      debtId,
      calculatedByUserId: actorUserId,
      inputSnapshot: { monthlyPaymentOriginal, extraPaymentOriginal, balance: debt.currentBalanceOriginal, annualInterestRate: debt.annualInterestRate },
      monthsToPayoff: months,
      totalInterestOriginal: totalInterest,
      totalInterestBase: currency.convert(totalInterest, debt.originalCurrency, debt.baseCurrency),
      payoffDate,
      recommendedExtraOriginal: roundMoney(Math.max(0, Number(debt.currentBalanceOriginal) * 0.01)),
      generatedSchedule: schedule
    }, "calc");
    await auditLog.record({ workspaceId: debt.workspaceId, actorUserId, action: "CALCULATION_RUN", entityType: "DebtCalculationResult", entityId: result.id, after: result });
    return result;
  }

  return { calculateDebt };
}
