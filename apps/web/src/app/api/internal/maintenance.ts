import { sql, withJob } from "@posthumous/db";

/**
 * withJob requires a workspace id. The maintenance functions ignore that id.
 * They only check that the worker GUC is set. RLS cannot list every workspace.
 */
const MAINTENANCE_WORKSPACE_ID = "00000000-0000-0000-0000-000000000000";

export async function drainOutbox(): Promise<{ published: number; held: number }> {
  const row = await withJob({ workspaceId: MAINTENANCE_WORKSPACE_ID }, async (tx) => {
    const result = await sql<{ published: number; held: number }>`
      select published, held from app.drain_outbox(25)
    `.execute(tx);
    return result.rows[0];
  });
  return { published: Number(row?.published ?? 0), held: Number(row?.held ?? 0) };
}

export async function sweepLeases(): Promise<{ sessionsExpired: number; turnsFlagged: number; turnsClosed: number }> {
  const row = await withJob({ workspaceId: MAINTENANCE_WORKSPACE_ID }, async (tx) => {
    const result = await sql<{ sessions_expired: number; turns_flagged: number; turns_closed: number }>`
      select sessions_expired, turns_flagged, turns_closed from app.sweep_runtime_leases()
    `.execute(tx);
    return result.rows[0];
  });
  return {
    sessionsExpired: Number(row?.sessions_expired ?? 0),
    turnsFlagged: Number(row?.turns_flagged ?? 0),
    turnsClosed: Number(row?.turns_closed ?? 0),
  };
}

