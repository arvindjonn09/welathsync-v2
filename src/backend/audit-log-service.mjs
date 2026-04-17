export function createAuditLogService(store) {
  async function record({ workspaceId, actorUserId, action, entityType, entityId, before, after, metadata }, writer = store) {
    return writer.insert("auditLogs", {
      workspaceId,
      actorUserId,
      action,
      entityType,
      entityId,
      before,
      after,
      metadata
    }, "audit");
  }

  return { record };
}
