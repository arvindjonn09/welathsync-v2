import { addUtcMonths, utcStartOfDay } from "../lib/time.mjs";

export function createInsightsService({ store, permissions }) {
  function getWorkspaceInsights({ actorUserId, workspaceId }) {
    const { workspace } = permissions.assertWorkspaceReadable(actorUserId, workspaceId);
    const snapshot = buildSnapshot(store, workspace);
    const paymentHistory = buildPaymentHistory(snapshot);
    const actualVsPlanned = buildActualVsPlanned(snapshot);
    const debtPayoffProjection = buildDebtPayoffProjection(snapshot);
    const extraPaymentImpact = buildExtraPaymentImpact(snapshot);
    const netPositionProjection = buildNetPositionProjection(snapshot, debtPayoffProjection);
    const debtVsInvestmentGuidance = buildDebtVsInvestmentGuidance(snapshot);
    const safetyBufferSummary = buildSafetyBufferSummary(snapshot);
    const timeline = buildTimeline(snapshot, debtPayoffProjection);
    const behaviorInsights = buildBehaviorInsights(snapshot, actualVsPlanned);
    const topActions = buildTopActions({
      snapshot,
      actualVsPlanned,
      debtPayoffProjection,
      extraPaymentImpact,
      debtVsInvestmentGuidance,
      safetyBufferSummary
    });

    return {
      workspace: {
        id: workspace.id,
        name: workspace.name,
        baseCurrency: workspace.baseCurrency
      },
      generatedAt: store.now(),
      topActions,
      paymentHistory,
      actualVsPlanned,
      debtPayoffProjection,
      extraPaymentImpact,
      netPositionProjection,
      debtVsInvestmentGuidance,
      safetyBufferSummary,
      timeline,
      behaviorInsights
    };
  }

  return { getWorkspaceInsights };
}

function buildSnapshot(store, workspace) {
  const debts = store.where("debts", (debt) => debt.workspaceId === workspace.id && debt.status === "ACTIVE");
  const investments = store.where("investments", (investment) => investment.workspaceId === workspace.id && investment.status === "ACTIVE");
  const cycles = store.where("paymentCycles", (cycle) => cycle.workspaceId === workspace.id)
    .sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt));
  const plans = store.where("paymentPlans", (plan) => plan.workspaceId === workspace.id && plan.status !== "CANCELLED");
  const contributions = store.where("paymentContributions", (contribution) => plans.some((plan) => plan.id === contribution.paymentPlanId));
  const events = store.where("paymentEvents", (event) => event.workspaceId === workspace.id && event.status === "RECORDED")
    .sort((a, b) => new Date(a.paidAt) - new Date(b.paidAt));
  const calculations = store.where("debtCalculationResults", (result) => debts.some((debt) => debt.id === result.debtId))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const reminders = store.where("reminderJobs", (job) => job.workspaceId === workspace.id);
  const valueHistory = store.where("investmentValueHistory", (history) => investments.some((investment) => investment.id === history.investmentId));
  const now = store.now();
  const totals = {
    debtBase: roundMoney(debts.reduce((sum, debt) => sum + Number(debt.currentBalanceBase || 0), 0)),
    investmentBase: roundMoney(investments.reduce((sum, investment) => sum + Number(investment.currentValueBase || 0), 0)),
    plannedBase: roundMoney(plans.reduce((sum, plan) => sum + Number(plan.plannedAmountBase || 0), 0)),
    paidBase: roundMoney(events.reduce((sum, event) => sum + Number(event.amountBase || 0), 0))
  };
  totals.netBase = roundMoney(totals.investmentBase - totals.debtBase);
  return { store, workspace, debts, investments, cycles, plans, contributions, events, calculations, reminders, valueHistory, totals, now };
}

function buildPaymentHistory(snapshot) {
  return snapshot.events.map((event) => {
    const debt = snapshot.debts.find((item) => item.id === event.debtId);
    const cycle = snapshot.cycles.find((item) => item.id === event.cycleId);
    return {
      id: event.id,
      debtId: event.debtId,
      debtName: debt?.name ?? "Unknown debt",
      cycleId: event.cycleId,
      cycleName: cycle?.name ?? "Unknown cycle",
      paidAt: event.paidAt,
      amountBase: Number(event.amountBase),
      currency: snapshot.workspace.baseCurrency,
      note: event.note
    };
  });
}

function buildActualVsPlanned(snapshot) {
  const byCycle = snapshot.cycles.map((cycle) => {
    const plans = snapshot.plans.filter((plan) => plan.cycleId === cycle.id);
    const events = snapshot.events.filter((event) => event.cycleId === cycle.id);
    const plannedBase = roundMoney(plans.reduce((sum, plan) => sum + Number(plan.plannedAmountBase || 0), 0));
    const actualBase = roundMoney(events.reduce((sum, event) => sum + Number(event.amountBase || 0), 0));
    return {
      cycleId: cycle.id,
      cycleName: cycle.name,
      status: cycle.status,
      plannedBase,
      actualBase,
      varianceBase: roundMoney(actualBase - plannedBase),
      completionRatio: plannedBase > 0 ? roundMoney(actualBase / plannedBase) : null
    };
  });
  return {
    currency: snapshot.workspace.baseCurrency,
    totalPlannedBase: roundMoney(byCycle.reduce((sum, item) => sum + item.plannedBase, 0)),
    totalActualBase: roundMoney(byCycle.reduce((sum, item) => sum + item.actualBase, 0)),
    cycles: byCycle
  };
}

function buildDebtPayoffProjection(snapshot) {
  const debts = snapshot.debts.map((debt) => {
    const monthlyPaymentOriginal = Math.max(Number(debt.minimumPaymentOriginal || 0), 1);
    const projection = projectDebt({
      balanceOriginal: Number(debt.currentBalanceOriginal || 0),
      annualInterestRate: Number(debt.annualInterestRate || 0),
      monthlyPaymentOriginal
    });
    const baseRate = Number(debt.currentBalanceOriginal) > 0 ? Number(debt.currentBalanceBase) / Number(debt.currentBalanceOriginal) : 1;
    return {
      debtId: debt.id,
      debtName: debt.name,
      balanceBase: Number(debt.currentBalanceBase),
      monthsToPayoff: projection.monthsToPayoff,
      payoffDate: addUtcMonths(snapshot.now, projection.monthsToPayoff),
      totalInterestBase: roundMoney(projection.totalInterestOriginal * baseRate),
      explanation: `Uses current balance, interest rate, and minimum payment for ${debt.name}.`
    };
  });
  return {
    currency: snapshot.workspace.baseCurrency,
    debts,
    totalDebtBase: snapshot.totals.debtBase,
    totalProjectedInterestBase: roundMoney(debts.reduce((sum, debt) => sum + debt.totalInterestBase, 0))
  };
}

function buildExtraPaymentImpact(snapshot) {
  const debts = snapshot.debts.map((debt) => {
    const monthlyPaymentOriginal = Math.max(Number(debt.minimumPaymentOriginal || 0), 1);
    const extraOriginal = roundMoney(Math.max(25, Number(debt.currentBalanceOriginal || 0) * 0.01));
    const base = projectDebt({
      balanceOriginal: Number(debt.currentBalanceOriginal || 0),
      annualInterestRate: Number(debt.annualInterestRate || 0),
      monthlyPaymentOriginal
    });
    const withExtra = projectDebt({
      balanceOriginal: Number(debt.currentBalanceOriginal || 0),
      annualInterestRate: Number(debt.annualInterestRate || 0),
      monthlyPaymentOriginal: monthlyPaymentOriginal + extraOriginal
    });
    const baseRate = Number(debt.currentBalanceOriginal) > 0 ? Number(debt.currentBalanceBase) / Number(debt.currentBalanceOriginal) : 1;
    return {
      debtId: debt.id,
      debtName: debt.name,
      extraPaymentOriginal: extraOriginal,
      monthsSaved: Math.max(0, base.monthsToPayoff - withExtra.monthsToPayoff),
      interestSavedBase: roundMoney(Math.max(0, base.totalInterestOriginal - withExtra.totalInterestOriginal) * baseRate),
      explanation: `Compares payoff using current minimum payment versus minimum plus ${extraOriginal} in the debt currency.`
    };
  });
  return {
    currency: snapshot.workspace.baseCurrency,
    debts,
    bestDebt: debts.sort((a, b) => b.interestSavedBase - a.interestSavedBase)[0] ?? null
  };
}

function buildNetPositionProjection(snapshot, payoffProjection) {
  const months = [0, 3, 6, 12];
  return {
    currency: snapshot.workspace.baseCurrency,
    points: months.map((month) => {
      const debtReduction = payoffProjection.debts.reduce((sum, debt) => {
        if (debt.monthsToPayoff === 0) return sum + debt.balanceBase;
        return sum + Math.min(debt.balanceBase, (debt.balanceBase / debt.monthsToPayoff) * month);
      }, 0);
      const remainingDebt = roundMoney(Math.max(0, snapshot.totals.debtBase - debtReduction));
      return {
        month,
        investmentBase: snapshot.totals.investmentBase,
        debtBase: remainingDebt,
        netBase: roundMoney(snapshot.totals.investmentBase - remainingDebt)
      };
    }),
    explanation: "Uses current investment base values and straight-line debt reduction from deterministic payoff projections."
  };
}

function buildDebtVsInvestmentGuidance(snapshot) {
  const highestDebt = [...snapshot.debts].sort((a, b) => Number(b.annualInterestRate || 0) - Number(a.annualInterestRate || 0))[0];
  if (!highestDebt) {
    return {
      recommendation: "No active debt to compare.",
      explanation: "Debt vs investment guidance needs at least one active debt.",
      highestDebtRate: 0
    };
  }
  const rate = Number(highestDebt.annualInterestRate || 0);
  const recommendation = rate >= 8
    ? "Prioritize extra debt payments before new investments."
    : rate <= 4
      ? "Consider balanced investing after required payments are covered."
      : "Split surplus between debt reduction and investing.";
  return {
    recommendation,
    highestDebtRate: rate,
    debtName: highestDebt.name,
    explanation: "Rule: >=8% favors debt payoff, <=4% allows balanced investing, otherwise split surplus."
  };
}

function buildSafetyBufferSummary(snapshot) {
  const monthlyPlanned = monthlyAverage(snapshot.plans.map((plan) => Number(plan.plannedAmountBase || 0)));
  const cashBase = snapshot.investments
    .filter((investment) => investment.type === "CASH")
    .reduce((sum, investment) => sum + Number(investment.currentValueBase || 0), 0);
  const monthsCovered = monthlyPlanned > 0 ? roundMoney(cashBase / monthlyPlanned) : null;
  const status = monthsCovered === null
    ? "unknown"
    : monthsCovered >= 3
      ? "healthy"
      : monthsCovered >= 1
        ? "thin"
        : "low";
  return {
    currency: snapshot.workspace.baseCurrency,
    cashBase: roundMoney(cashBase),
    averageMonthlyPlannedBase: roundMoney(monthlyPlanned),
    monthsCovered,
    status,
    explanation: "Uses CASH investments as buffer and average planned payment load as monthly need."
  };
}

function buildTimeline(snapshot, payoffProjection) {
  const items = [];
  for (const cycle of snapshot.cycles) {
    items.push({ date: cycle.dueAt ?? cycle.endsAt, type: "payment-cycle", label: `${cycle.name} ${cycle.status.toLowerCase()}`, status: cycle.status });
  }
  for (const reminder of snapshot.reminders) {
    items.push({ date: reminder.runAt, type: "reminder", label: `Reminder ${reminder.status.toLowerCase()}`, status: reminder.status });
  }
  for (const debt of payoffProjection.debts) {
    items.push({ date: debt.payoffDate, type: "debt-payoff", label: `${debt.debtName} projected payoff`, status: "PROJECTED" });
  }
  for (const event of snapshot.events) {
    items.push({ date: event.paidAt, type: "payment-event", label: `Payment recorded`, status: "RECORDED" });
  }
  return items
    .filter((item) => item.date)
    .sort((a, b) => new Date(a.date) - new Date(b.date))
    .slice(0, 20);
}

function buildBehaviorInsights(snapshot, actualVsPlanned) {
  const insights = [];
  if (snapshot.debts.length === 0 && snapshot.investments.length === 0) {
    insights.push({ type: "sparse-data", message: "Add a debt or investment to unlock useful trends.", explanation: "Sparse workspace data limits behavioral conclusions." });
    return insights;
  }
  const completedCycles = actualVsPlanned.cycles.filter((cycle) => cycle.plannedBase > 0);
  const onTrackCycles = completedCycles.filter((cycle) => cycle.actualBase >= cycle.plannedBase);
  if (completedCycles.length > 0) {
    insights.push({
      type: "payment-follow-through",
      message: `${onTrackCycles.length} of ${completedCycles.length} planned cycles met or exceeded plan.`,
      explanation: "Compares actual recorded payments against planned base amounts."
    });
  } else {
    insights.push({ type: "planning-needed", message: "No payment plans yet.", explanation: "Payment behavior needs at least one planned cycle." });
  }
  const staleInvestments = snapshot.investments.filter((investment) => daysBetween(investment.valueUpdatedAt, snapshot.now) >= Number(investment.staleAfterDays || 30));
  if (staleInvestments.length > 0) {
    insights.push({ type: "stale-values", message: `${staleInvestments.length} investment value update is stale.`, explanation: "Uses each investment stale threshold." });
  }
  return insights;
}

function buildTopActions({ snapshot, actualVsPlanned, debtPayoffProjection, extraPaymentImpact, debtVsInvestmentGuidance, safetyBufferSummary }) {
  const actions = [];
  const unplannedDebt = snapshot.debts.find((debt) => !snapshot.plans.some((plan) => plan.debtId === debt.id));
  if (unplannedDebt) {
    actions.push({
      title: `Plan payment for ${unplannedDebt.name}`,
      priority: 100,
      reason: "Active debt has no payment plan.",
      actionType: "payment-plan"
    });
  }
  const overdueCycle = snapshot.cycles.find((cycle) => cycle.status !== "PAID" && cycle.dueAt && new Date(cycle.dueAt) <= snapshot.now);
  if (overdueCycle) {
    actions.push({
      title: `Mark ${overdueCycle.name} paid or update plan`,
      priority: 95,
      reason: "Cycle due date has passed and is not marked paid.",
      actionType: "cycle-review"
    });
  }
  if (extraPaymentImpact.bestDebt && extraPaymentImpact.bestDebt.interestSavedBase > 0) {
    actions.push({
      title: `Add extra payment to ${extraPaymentImpact.bestDebt.debtName}`,
      priority: 80,
      reason: `Estimated interest saved: ${extraPaymentImpact.bestDebt.interestSavedBase} ${snapshot.workspace.baseCurrency}.`,
      actionType: "extra-payment"
    });
  }
  if (safetyBufferSummary.status === "low" || safetyBufferSummary.status === "thin") {
    actions.push({
      title: "Build cash safety buffer",
      priority: safetyBufferSummary.status === "low" ? 78 : 60,
      reason: `Safety buffer status is ${safetyBufferSummary.status}.`,
      actionType: "safety-buffer"
    });
  }
  if (debtVsInvestmentGuidance.highestDebtRate >= 8) {
    actions.push({
      title: "Prioritize high-interest debt",
      priority: 75,
      reason: debtVsInvestmentGuidance.explanation,
      actionType: "debt-vs-investment"
    });
  }
  if (actions.length === 0) {
    actions.push({
      title: "Keep records current",
      priority: 10,
      reason: "No urgent issues found from current workspace data.",
      actionType: "maintenance"
    });
  }
  return actions.sort((a, b) => b.priority - a.priority).slice(0, 3).map(({ priority, ...action }) => action);
}

function projectDebt({ balanceOriginal, annualInterestRate, monthlyPaymentOriginal }) {
  let balance = Number(balanceOriginal);
  const monthlyRate = Number(annualInterestRate || 0) / 100 / 12;
  let totalInterestOriginal = 0;
  let monthsToPayoff = 0;
  while (balance > 0 && monthsToPayoff < 600) {
    const interest = roundMoney(balance * monthlyRate);
    const principal = Math.min(balance + interest, monthlyPaymentOriginal) - interest;
    if (principal <= 0) break;
    balance = roundMoney(balance + interest - monthlyPaymentOriginal);
    if (balance < 0) balance = 0;
    totalInterestOriginal = roundMoney(totalInterestOriginal + interest);
    monthsToPayoff += 1;
  }
  return { monthsToPayoff, totalInterestOriginal };
}

function monthlyAverage(values) {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function daysBetween(from, to) {
  return Math.floor((utcStartOfDay(to) - utcStartOfDay(from)) / (1000 * 60 * 60 * 24));
}

function roundMoney(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}
