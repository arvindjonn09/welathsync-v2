import { PrismaClient } from "@prisma/client";
import { ensurePrismaSqliteSchema } from "./prisma-sqlite-bootstrap.mjs";
import { NotFoundError } from "./errors.mjs";
import { cloneJson } from "./validation.mjs";

const COLLECTIONS = {
  users: "user",
  authSessions: "authSession",
  workspaces: "workspace",
  workspaceMembers: "workspaceMember",
  workspaceInvites: "workspaceInvite",
  debts: "debt",
  debtCalculationResults: "debtCalculationResult",
  paymentCycles: "paymentCycle",
  paymentPlans: "paymentPlan",
  paymentContributions: "paymentContribution",
  paymentEvents: "paymentEvent",
  investments: "investment",
  investmentValueHistory: "investmentValueHistory",
  reminderRules: "reminderRule",
  reminderJobs: "reminderJob",
  reminderDeliveries: "reminderDelivery",
  notificationPreferences: "notificationPreference",
  exchangeRates: "exchangeRate",
  exchangeRateRefreshLogs: "exchangeRateRefreshLog",
  supportRequests: "supportRequest",
  supportNotes: "supportNote",
  auditLogs: "auditLog"
};

const DATE_FIELDS = new Set([
  "emailVerifiedAt",
  "expiresAt",
  "revokedAt",
  "joinedAt",
  "leftAt",
  "expiresAt",
  "acceptedAt",
  "revokedAt",
  "nextDueDate",
  "payoffDate",
  "scheduledFor",
  "startsAt",
  "endsAt",
  "dueAt",
  "paidAt",
  "valueUpdatedAt",
  "recordedAt",
  "nextRunAt",
  "runAt",
  "sentAt",
  "effectiveAt",
  "startedAt",
  "finishedAt",
  "createdAt",
  "updatedAt"
]);

const NUMBER_FIELDS = new Set([
  "originalPrincipal",
  "currentBalanceOriginal",
  "currentBalanceBase",
  "annualInterestRate",
  "minimumPaymentOriginal",
  "amountOriginal",
  "amountBase",
  "totalInterestOriginal",
  "totalInterestBase",
  "recommendedExtraOriginal",
  "plannedAmountOriginal",
  "plannedAmountBase",
  "percentShare",
  "currentValueOriginal",
  "currentValueBase",
  "valueOriginal",
  "valueBase",
  "rate"
]);

const UPDATED_AT_COLLECTIONS = new Set([
  "users",
  "authSessions",
  "workspaces",
  "workspaceMembers",
  "workspaceInvites",
  "debts",
  "paymentCycles",
  "paymentPlans",
  "paymentContributions",
  "paymentEvents",
  "investments",
  "reminderRules",
  "reminderJobs",
  "reminderDeliveries",
  "notificationPreferences",
  "supportRequests",
  "supportNotes"
]);

export async function createPrismaStore({ prisma = new PrismaClient(), now = () => new Date() } = {}) {
  await ensurePrismaSqliteSchema(prisma);

  const data = Object.fromEntries(Object.keys(COLLECTIONS).map((name) => [name, []]));
  let sequence = Date.now();

  async function hydrate() {
    for (const [collection, delegateName] of Object.entries(COLLECTIONS)) {
      data[collection] = (await prisma[delegateName].findMany()).map(serializeRecord);
    }
  }

  await hydrate();

  function nextId(prefix) {
    return `${prefix}_${sequence++}`;
  }

  async function insert(collection, attrs, prefix = collection.slice(0, -1), tx = prisma) {
    const timestamp = now();
    const record = {
      id: attrs.id ?? nextId(prefix),
      ...cloneJson(attrs),
      createdAt: attrs.createdAt ?? timestamp,
      ...(UPDATED_AT_COLLECTIONS.has(collection) ? { updatedAt: attrs.updatedAt ?? timestamp } : {})
    };
    const created = serializeRecord(await tx[COLLECTIONS[collection]].create({ data: toPrismaData(record) }));
    data[collection].push(created);
    return cloneJson(created);
  }

  async function update(collection, id, patch, tx = prisma) {
    const index = data[collection].findIndex((record) => record.id === id);
    if (index < 0) throw new NotFoundError(collection);
    const updated = serializeRecord(await tx[COLLECTIONS[collection]].update({
      where: { id },
      data: toPrismaData({
        ...patch,
        ...(UPDATED_AT_COLLECTIONS.has(collection) ? { updatedAt: now() } : {})
      })
    }));
    data[collection][index] = updated;
    return cloneJson(updated);
  }

  function findById(collection, id) {
    const record = data[collection].find((item) => item.id === id);
    return record ? cloneJson(record) : undefined;
  }

  function requireById(collection, id, name = collection) {
    const record = findById(collection, id);
    if (!record) throw new NotFoundError(name);
    return record;
  }

  function where(collection, predicate) {
    return data[collection].filter(predicate).map(cloneJson);
  }

  function first(collection, predicate) {
    const record = data[collection].find(predicate);
    return record ? cloneJson(record) : undefined;
  }

  async function transaction(callback) {
    return prisma.$transaction(async (tx) => callback({ insert: (collection, attrs, prefix) => insert(collection, attrs, prefix, tx), update: (collection, id, patch) => update(collection, id, patch, tx) }));
  }

  async function reset() {
    for (const delegateName of Object.values(COLLECTIONS).reverse()) {
      await prisma[delegateName].deleteMany();
    }
    for (const collection of Object.keys(data)) {
      data[collection].length = 0;
    }
    await hydrate();
  }

  return {
    data,
    insert,
    update,
    findById,
    requireById,
    where,
    first,
    transaction,
    reset,
    hydrate,
    prisma,
    now
  };
}

function toPrismaData(record) {
  return Object.fromEntries(
    Object.entries(record)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => [key, DATE_FIELDS.has(key) && value ? new Date(value) : value])
  );
}

function serializeRecord(record) {
  const serialized = JSON.parse(JSON.stringify(record));
  for (const key of Object.keys(serialized)) {
    if (NUMBER_FIELDS.has(key) && serialized[key] !== null && serialized[key] !== undefined) {
      serialized[key] = Number(serialized[key]);
    }
  }
  return serialized;
}
