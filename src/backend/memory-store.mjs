import { NotFoundError } from "./errors.mjs";
import { cloneJson } from "./validation.mjs";

const COLLECTIONS = [
  "users",
  "authSessions",
  "workspaces",
  "workspaceMembers",
  "workspaceInvites",
  "debts",
  "debtCalculationResults",
  "paymentCycles",
  "paymentPlans",
  "paymentContributions",
  "paymentEvents",
  "investments",
  "investmentValueHistory",
  "reminderRules",
  "reminderJobs",
  "reminderDeliveries",
  "notificationPreferences",
  "exchangeRates",
  "exchangeRateRefreshLogs",
  "supportRequests",
  "supportNotes",
  "auditLogs"
];

export function createMemoryStore(now = () => new Date()) {
  const data = Object.fromEntries(COLLECTIONS.map((name) => [name, []]));
  let sequence = 1;

  function nextId(prefix) {
    return `${prefix}_${sequence++}`;
  }

  function insert(collection, attrs, prefix = collection.slice(0, -1)) {
    const timestamp = now();
    const record = {
      id: attrs.id ?? nextId(prefix),
      ...cloneJson(attrs),
      createdAt: attrs.createdAt ?? timestamp,
      updatedAt: attrs.updatedAt ?? timestamp
    };
    data[collection].push(record);
    return cloneJson(record);
  }

  function update(collection, id, patch) {
    const index = data[collection].findIndex((record) => record.id === id);
    if (index < 0) throw new NotFoundError(collection);
    const updated = {
      ...data[collection][index],
      ...cloneJson(patch),
      id,
      updatedAt: now()
    };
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

  return {
    data,
    insert,
    update,
    findById,
    requireById,
    where,
    first,
    now
  };
}
