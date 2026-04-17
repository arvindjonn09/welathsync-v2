export function createJobRunner({ store, auditLog }) {
  async function runJob(name, handler, { now = store.now(), metadata = {} } = {}) {
    await auditLog.record({
      action: "UPDATE",
      entityType: "JobRun",
      entityId: name,
      metadata: { ...metadata, status: "STARTED", startedAt: now }
    });
    try {
      const result = await handler();
      await auditLog.record({
        action: "UPDATE",
        entityType: "JobRun",
        entityId: name,
        metadata: { ...metadata, status: "SUCCESS", finishedAt: store.now(), result }
      });
      return result;
    } catch (error) {
      await auditLog.record({
        action: "UPDATE",
        entityType: "JobRun",
        entityId: name,
        metadata: {
          ...metadata,
          status: "FAILED",
          finishedAt: store.now(),
          error: error instanceof Error ? error.message : String(error)
        }
      });
      throw error;
    }
  }

  return { runJob };
}
