import { sql, withJob } from "@posthumous/db";
import { deleteObjectWithReceipt } from "@posthumous/storage";

/** withJob needs a workspace id; the maintenance functions only check that a job scope is set (see 0011, 0038, 0040). */
const MAINTENANCE_WORKSPACE_ID = "00000000-0000-0000-0000-000000000000";

export type ExpiryDeps = {
  deleteObject: (input: { key: string; bucket?: string }) => Promise<unknown>;
};

export type ExportExpiryResult = {
  expired: number;
  failed: number;
  orphansSwept: number;
};

type DueExportObjectRow = { export_id: string; bucket: string | null; object_key: string };

/** True when Postgres reports that migration 0040's helper function does not yet exist on an older database. */
function isMissingMigrationFunction(err: unknown): boolean {
  if (typeof err === "object" && err !== null && "code" in err && String((err as { code?: unknown }).code) === "42883") {
    return true;
  }
  const msg = err instanceof Error ? err.message.toLowerCase() : "";
  return msg.includes("due_orphaned_export_objects") && msg.includes("does not exist");
}

/**
 * Deletes export archives past their lifetime (mission X3) and sweeps orphaned objects left behind by FAILED or
 * stale exports such as `export_stale` (Wave 4D / migration 0040). The S3 object is always deleted first so a failed
 * delete is retried on the next run instead of leaving an orphan. Durable maintenance job; returns counts only.
 */
export async function expireDueExports(
  limit = 25,
  deps: ExpiryDeps = { deleteObject: deleteObjectWithReceipt },
): Promise<ExportExpiryResult> {
  const due = await withJob({ workspaceId: MAINTENANCE_WORKSPACE_ID }, async (tx) => {
    const result = await sql<DueExportObjectRow>`
      select export_id, bucket, object_key from app.due_export_objects(${limit})
    `.execute(tx);
    return result.rows;
  });
  let expired = 0;
  let failed = 0;
  let orphansSwept = 0;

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

  // Sweep orphaned uploads from FAILED or stale exports (migration 0040).
  // Degrades gracefully if migration 0040 has not yet been applied on an older database, so lease-sweep never breaks.
  let orphans: DueExportObjectRow[] = [];
  try {
    orphans = await withJob({ workspaceId: MAINTENANCE_WORKSPACE_ID }, async (tx) => {
      const result = await sql<DueExportObjectRow>`
        select export_id, bucket, object_key from app.due_orphaned_export_objects(${limit})
      `.execute(tx);
      return result.rows;
    });
  } catch (err) {
    if (!isMissingMigrationFunction(err)) {
      failed += 1;
    }
    return { expired, failed, orphansSwept };
  }

  for (const row of orphans) {
    try {
      await deps.deleteObject({ key: row.object_key, ...(row.bucket ? { bucket: row.bucket } : {}) });
      const cleared = await withJob({ workspaceId: MAINTENANCE_WORKSPACE_ID }, async (tx) => {
        const result = await sql<{ ok: boolean }>`
          select app.clear_orphaned_export_object(${row.export_id}::uuid) as ok
        `.execute(tx);
        return result.rows[0]?.ok === true;
      });
      if (cleared) orphansSwept += 1;
    } catch {
      failed += 1;
    }
  }

  return { expired, failed, orphansSwept };
}
