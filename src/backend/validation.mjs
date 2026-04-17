import { ValidationError } from "./errors.mjs";

const CURRENCY_RE = /^[A-Z]{3}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(email) {
  return requireString(email, "email").trim().toLowerCase();
}

export function requireString(value, field) {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new ValidationError(`${field} is required.`);
  }
  return value.trim();
}

export function requireEmail(value, field = "email") {
  const email = normalizeEmail(value);
  if (!EMAIL_RE.test(email)) throw new ValidationError(`${field} must be a valid email address.`);
  return email;
}

export function requireCurrency(value, field = "currency") {
  const currency = requireString(value, field).toUpperCase();
  if (!CURRENCY_RE.test(currency)) throw new ValidationError(`${field} must be a 3-letter ISO currency code.`);
  return currency;
}

export function requirePositiveNumber(value, field) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) throw new ValidationError(`${field} must be a positive number.`);
  return roundMoney(number);
}

export function requireNonNegativeNumber(value, field) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) throw new ValidationError(`${field} must be zero or greater.`);
  return roundMoney(number);
}

export function optionalPositiveNumber(value, field) {
  if (value === undefined || value === null || value === "") return undefined;
  return requirePositiveNumber(value, field);
}

export function requireEnum(value, field, allowed) {
  if (!allowed.includes(value)) {
    throw new ValidationError(`${field} must be one of: ${allowed.join(", ")}.`);
  }
  return value;
}

export function requireDate(value, field) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) throw new ValidationError(`${field} must be a valid date.`);
  return date;
}

export function requireDateRange(startsAt, endsAt) {
  const start = requireDate(startsAt, "startsAt");
  const end = requireDate(endsAt, "endsAt");
  if (end <= start) throw new ValidationError("endsAt must be after startsAt.");
  return { startsAt: start, endsAt: end };
}

export function roundMoney(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

export function cloneJson(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}
