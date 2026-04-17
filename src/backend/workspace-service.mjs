import { ConflictError, NotFoundError } from "./errors.mjs";
import { normalizeEmail, requireCurrency, requireEmail, requireString } from "./validation.mjs";

export function createWorkspaceService({ store, permissions, auditLog, auth, emailSender }) {
  async function createJointWorkspace({ actorUserId, name, baseCurrency }) {
    auth.assertActiveUser(actorUserId);
    permissions.assertNoOtherActiveJointWorkspace(actorUserId);
    return withTransaction(async (writer) => {
      const workspace = await writer.insert("workspaces", {
        name: requireString(name, "name"),
        type: "JOINT",
        status: "ACTIVE",
        baseCurrency: requireCurrency(baseCurrency, "baseCurrency"),
        createdByUserId: actorUserId
      }, "workspace");
      const member = await writer.insert("workspaceMembers", {
        workspaceId: workspace.id,
        userId: actorUserId,
        role: "OWNER",
        status: "ACTIVE",
        joinedAt: store.now()
      }, "member");
      await writer.update("users", actorUserId, { activeJointWorkspaceId: workspace.id });
      await auditLog.record({
        workspaceId: workspace.id,
        actorUserId,
        action: "CREATE",
        entityType: "Workspace",
        entityId: workspace.id,
        after: { workspace, member }
      }, writer);
      return workspace;
    });
  }

  async function invitePartner({ actorUserId, workspaceId, email, idempotencyKey }) {
    permissions.assertWorkspaceMutable(actorUserId, workspaceId);
    permissions.assertJointMemberCapacity(workspaceId);
    const normalizedEmail = requireEmail(email);
    const actor = store.requireById("users", actorUserId, "User");
    if (normalizeEmail(actor.email) === normalizedEmail) {
      throw new ConflictError("You cannot invite yourself to a joint workspace.");
    }
    const existingUser = auth.findUserByEmail(normalizedEmail);
    if (existingUser) permissions.assertNoOtherActiveJointWorkspace(existingUser.id, workspaceId);
    const existingInvite = store.first(
      "workspaceInvites",
      (invite) => invite.workspaceId === workspaceId && invite.email === normalizedEmail && invite.status === "PENDING"
    );
    if (existingInvite) return existingInvite;
    const invite = await store.insert("workspaceInvites", {
      workspaceId,
      email: normalizedEmail,
      tokenHash: idempotencyKey ? `invite:${workspaceId}:${idempotencyKey}` : `invite:${workspaceId}:${normalizedEmail}`,
      status: "PENDING",
      invitedByUserId: actorUserId,
      expiresAt: new Date(store.now().getTime() + 1000 * 60 * 60 * 24 * 14)
    }, "invite");
    let deliveryError;
    if (emailSender) {
      try {
        emailSender({ to: normalizedEmail, workspaceId, inviteId: invite.id });
      } catch (error) {
        deliveryError = error instanceof Error ? error.message : String(error);
      }
    }
    await auditLog.record({
      workspaceId,
      actorUserId,
      action: "INVITE_SENT",
      entityType: "WorkspaceInvite",
      entityId: invite.id,
      after: invite,
      metadata: { deliveryError }
    });
    return invite;
  }

  async function acceptInvite({ actorUserId, tokenHash }) {
    auth.assertActiveUser(actorUserId);
    const invite = store.first("workspaceInvites", (item) => item.tokenHash === requireString(tokenHash, "tokenHash"));
    if (!invite) throw new NotFoundError("WorkspaceInvite");
    if (invite.status !== "PENDING") throw new ConflictError("Invite is no longer pending.");
    if (new Date(invite.expiresAt) < store.now()) throw new ConflictError("Invite has expired.");
    const actor = store.requireById("users", actorUserId, "User");
    if (normalizeEmail(actor.email) !== invite.email) throw new ConflictError("Invite email does not match this user.");
    permissions.assertNoOtherActiveJointWorkspace(actorUserId, invite.workspaceId);
    permissions.assertJointMemberCapacity(invite.workspaceId);
    const existingMember = store.first(
      "workspaceMembers",
      (member) => member.workspaceId === invite.workspaceId && member.userId === actorUserId
    );
    return withTransaction(async (writer) => {
      const member = existingMember
        ? await writer.update("workspaceMembers", existingMember.id, { status: "ACTIVE", role: "PARTNER", joinedAt: store.now(), leftAt: undefined })
        : await writer.insert("workspaceMembers", {
            workspaceId: invite.workspaceId,
            userId: actorUserId,
            role: "PARTNER",
            status: "ACTIVE",
            joinedAt: store.now()
          }, "member");
      const accepted = await writer.update("workspaceInvites", invite.id, {
        status: "ACCEPTED",
        acceptedByUserId: actorUserId,
        acceptedAt: store.now()
      });
      await writer.update("users", actorUserId, { activeJointWorkspaceId: invite.workspaceId });
      await auditLog.record({
        workspaceId: invite.workspaceId,
        actorUserId,
        action: "INVITE_ACCEPTED",
        entityType: "WorkspaceInvite",
        entityId: invite.id,
        before: invite,
        after: accepted,
        metadata: { memberId: member.id }
      }, writer);
      return { invite: accepted, member };
    });
  }

  function listWorkspaceMembers({ actorUserId, workspaceId }) {
    permissions.assertWorkspaceReadable(actorUserId, workspaceId);
    return store.where("workspaceMembers", (member) => member.workspaceId === workspaceId && member.status === "ACTIVE");
  }

  function withTransaction(callback) {
    return store.transaction ? store.transaction(callback) : callback(store);
  }

  return { createJointWorkspace, invitePartner, acceptInvite, listWorkspaceMembers };
}
