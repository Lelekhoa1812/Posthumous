import { sql, withJob } from "@posthumous/db";
import { deleteObjectWithReceipt } from "@posthumous/storage";

/** withJob needs a workspace id; the maintenance functions only check that a job scope is set (see 0011, 0038). */
const MAINTENANCE_WORKSPACE_ID = "00000000-0000-0000-0000-000000000000";

export type ExpiryDeps = {
  deleteObject: (input: { key: string; bucket?: string }) => Promise<unknown>;
};

/**
 * Deletes export archives past their lifetime (mission X3): the object first, then the row moves to EXPIRED, so a
 * failed delete is retried on the next run instead of leaving an orphan. Durable maintenance job; returns counts only.
 */
export async function expireDueExports(limit = 25, deps: ExpiryDeps = { deleteObject: deleteObjectWithReceipt }): Promise<{ expired: number; failed: number }> {
  const due = await withJob({ workspaceId: MAINTENANCE_WORKSPACE_ID }, async (tx) => {
    const result = await sql<{ export_id: string; bucket: string | null; object_key: string }>`
      select export_id, bucket, object_key from app.due_export_objects(${limit})
    `.execute(tx);
    return result.rows;
  });
  let expired = 0;
  let failed = 0;
  for (const row of due) {
    try {
      await deps.deleteObject({ key: row.object_key, ...(row.bucket ? { bucket: row.bucket } : {}) });
      const marked = await withJob({ workspaceId: MAINTENANCE_WORKSPACE_ID }, async (tx) => {
        const result = await sql<{ ok: boolean }>`select app.mark_export_expired(${row.export_id}::uuid) as ok`.execute(tx);
        return result.rows[0]?.ok === true;
      });
      if (marked) expired += 1;
    } catch {
      failed += 1;
    }
  }
  return { expired, failed };
}
