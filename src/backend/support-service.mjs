import { requireEnum, requireString } from "./validation.mjs";

const PRIORITIES = ["LOW", "NORMAL", "HIGH", "URGENT"];

export function createSupportService({ store, permissions, auditLog }) {
  async function createSupportRequest({ actorUserId, workspaceId, subject, body, priority = "NORMAL" }) {
    if (workspaceId) permissions.assertWorkspaceReadable(actorUserId, workspaceId);
    const request = await store.insert("supportRequests", {
      workspaceId,
      userId: actorUserId,
      subject: requireString(subject, "subject"),
      body: requireString(body, "body"),
      priority: requireEnum(priority, "priority", PRIORITIES),
      status: "OPEN"
    }, "support");
    await auditLog.record({ workspaceId, actorUserId, action: "CREATE", entityType: "SupportRequest", entityId: request.id, after: request });
    return request;
  }

  async function addSupportNote({ actorUserId, supportRequestId, body, isInternal = true }) {
    const request = store.requireById("supportRequests", supportRequestId, "SupportRequest");
    if (request.workspaceId) permissions.assertWorkspaceReadable(actorUserId, request.workspaceId);
    const note = await store.insert("supportNotes", {
      supportRequestId,
      authorUserId: actorUserId,
      body: requireString(body, "body"),
      isInternal
    }, "note");
    await auditLog.record({ workspaceId: request.workspaceId, actorUserId, action: "CREATE", entityType: "SupportNote", entityId: note.id, after: note });
    return note;
  }

  return { createSupportRequest, addSupportNote };
}
