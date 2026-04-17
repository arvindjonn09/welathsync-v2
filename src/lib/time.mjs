export const IST_OFFSET_MINUTES = 5 * 60 + 30;

export function utcNow() {
  return new Date();
}

export function toUtcDate(value, field = "date") {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error(`${field} must be a valid date.`);
  return new Date(date.toISOString());
}

export function utcStartOfDay(value) {
  const date = toUtcDate(value);
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

export function utcStartOfMonth(value) {
  const date = toUtcDate(value);
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}

export function utcEndOfMonth(value) {
  const date = toUtcDate(value);
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0));
}

export function addUtcDays(value, days) {
  const date = toUtcDate(value);
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + days));
}

export function addUtcMonths(value, months) {
  const date = toUtcDate(value);
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1));
}

export function utcDateWithClampedDay(monthDate, dayOfMonth) {
  const monthStart = utcStartOfMonth(monthDate);
  const monthEnd = utcEndOfMonth(monthStart);
  return new Date(Date.UTC(
    monthStart.getUTCFullYear(),
    monthStart.getUTCMonth(),
    Math.min(Number(dayOfMonth), monthEnd.getUTCDate())
  ));
}

export function nextDailyIstRun(from = utcNow(), hour = 9, minute = 0) {
  const fromUtc = toUtcDate(from);
  const istNow = new Date(fromUtc.getTime() + IST_OFFSET_MINUTES * 60 * 1000);
  let nextIst = new Date(Date.UTC(
    istNow.getUTCFullYear(),
    istNow.getUTCMonth(),
    istNow.getUTCDate(),
    hour,
    minute,
    0,
    0
  ));
  if (istNow.getTime() >= nextIst.getTime()) {
    nextIst = new Date(nextIst.getTime());
    nextIst.setUTCDate(nextIst.getUTCDate() + 1);
  }
  return new Date(nextIst.getTime() - IST_OFFSET_MINUTES * 60 * 1000);
}

export function isSameUtcInstant(left, right) {
  return toUtcDate(left).getTime() === toUtcDate(right).getTime();
}

export function isWithinUtcDayRange(date, startsAt, endsAt) {
  const target = utcStartOfDay(date);
  return utcStartOfDay(startsAt) <= target && utcStartOfDay(endsAt) >= target;
}
