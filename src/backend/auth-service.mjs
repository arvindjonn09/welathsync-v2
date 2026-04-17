import { ConflictError } from "./errors.mjs";
import { requireEmail, requireString } from "./validation.mjs";
import { randomUUID } from "node:crypto";

export function createAuthService(store, auditLog) {
  function findUserByEmail(email) {
    const normalized = requireEmail(email);
    return store.first("users", (user) => user.email === normalized);
  }

  async function getOrCreateUser({ email, displayName }) {
    const normalized = requireEmail(email);
    const existing = findUserByEmail(normalized);
    if (existing) return existing;
    const user = await store.insert("users", {
      email: normalized,
      displayName: displayName ? requireString(displayName, "displayName") : undefined,
      status: "ACTIVE"
    }, "user");
    await auditLog.record({
      actorUserId: user.id,
      action: "CREATE",
      entityType: "User",
      entityId: user.id,
      after: user
    });
    return user;
  }

  async function createSession({ userId, tokenHash, expiresAt, ipAddress, userAgent }) {
    store.requireById("users", userId, "User");
    const session = await store.insert("authSessions", {
      userId,
      tokenHash: requireString(tokenHash, "tokenHash"),
      status: "ACTIVE",
      expiresAt,
      ipAddress,
      userAgent
    }, "session");
    await auditLog.record({
      actorUserId: userId,
      action: "LOGIN",
      entityType: "AuthSession",
      entityId: session.id,
      after: { id: session.id, userId: session.userId, status: session.status }
    });
    return session;
  }

  async function login({ email, displayName, ipAddress, userAgent }) {
    const user = await getOrCreateUser({ email, displayName });
    const session = await createSession({
      userId: user.id,
      tokenHash: `session:${randomUUID()}`,
      expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 24 * 30),
      ipAddress,
      userAgent
    });
    return { user, session };
  }

  function assertActiveUser(userId) {
    const user = store.requireById("users", userId, "User");
    if (user.status !== "ACTIVE") throw new ConflictError("User account is not active.");
    return user;
  }

  return { findUserByEmail, getOrCreateUser, createSession, login, assertActiveUser };
}
