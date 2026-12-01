import type { ReplicaState } from "@posthumous/contracts";
import { sql, withJob, type Tx } from "@posthumous/db";
import { createCloner, parseVoiceRef, replicaLabelPrefix, type Cloner } from "@posthumous/voice";
import { jobVoiceDeps, moveReplica } from "./voice";

/** withJob needs a workspace id; the listing function only checks that the worker scope is set. */
const MAINTENANCE_WORKSPACE_ID = "00000000-0000-0000-0000-000000000000";

/** Longer than any function lifetime, so a build that is still running is never touched. */
export const BUILD_STALE_MS = 20 * 60_000;
/** Gives an in-request delete time to finish before the schedule retries it. */
export const DELETE_STALE_MS = 2 * 60_000;

export type VoiceReconcileResult = {
  /** Builds that stopped part-way and were marked FAILED with `build_interrupted`. */
  interrupted: number;
  /** DELETING replicas whose provider voice is gone and which are now DELETED. */
  purged: number;
  /** Provider voices found by label and removed because their reference was never saved. */
  orphansRemoved: number;
  /** Rows left for the next run because the provider or the database refused. */
  held: number;
};

type StaleRow = { id: string; workspace_id: string; subject_id: string; state: string };
type Current = { state: string; provider_id: string; opaque_provider_ref: string | null; updated_at: Date | string };

async function loadCurrent(tx: Tx, id: string): Promise<Current | undefined> {
  return tx
    .selectFrom("replicas")
    .select(["state", "provider_id", "opaque_provider_ref", "updated_at"])
    .where("id", "=", id)
    .where("modality", "=", "VOICE")
    .forUpdate()
    .executeTakeFirst();
}

/** Removes the provider voice: by reference when it was saved, otherwise by label on Fish. */
async function removeAtProvider(cloner: Cloner, id: string, current: Current): Promise<number> {
  const ref = current.opaque_provider_ref ? parseVoiceRef(current.opaque_provider_ref) : null;
  if (ref) {
    await cloner.remove(ref);
    return 0;
  }
  return current.provider_id === "fish_audio" ? cloner.sweep(replicaLabelPrefix(id)) : 0;
}

async function interrupt(row: StaleRow, staleMs: number, out: VoiceReconcileResult): Promise<void> {
  const scope = { workspaceId: row.workspace_id, subjectId: row.subject_id };
  const before = await withJob(scope, (tx) => loadCurrent(tx, row.id));
  if (!before || (before.state !== "PROVISIONING" && before.state !== "VALIDATING")) return;
  if (Date.now() - new Date(before.updated_at).getTime() < staleMs) return;

  let removed = true;
  try {
    out.orphansRemoved += await removeAtProvider(createCloner(jobVoiceDeps(row.workspace_id)), row.id, before);
  } catch {
    removed = false;
  }
  // Without a saved reference a failed sweep cannot be retried from FAILED, so the row waits for the next run.
  if (!removed && !before.opaque_provider_ref) {
    out.held += 1;
    return;
  }

  await withJob(scope, async (tx) => {
    const current = await loadCurrent(tx, row.id);
    if (!current || current.state !== before.state || current.opaque_provider_ref !== before.opaque_provider_ref) return;
    const failed = await moveReplica(tx, row.id, current.state as ReplicaState, "fail", {}, { failure_code: "build_interrupted" });
    out.interrupted += 1;
    // The provider still holds the voice: hand it to the deletion loop, which retries until it is gone.
    if (!removed) await moveReplica(tx, row.id, failed.state as ReplicaState, "begin_deletion", {});
  });
}

async function purge(row: StaleRow, out: VoiceReconcileResult): Promise<void> {
  const scope = { workspaceId: row.workspace_id, subjectId: row.subject_id };
  const before = await withJob(scope, (tx) => loadCurrent(tx, row.id));
  if (!before || before.state !== "DELETING") return;
  try {
    out.orphansRemoved += await removeAtProvider(createCloner(jobVoiceDeps(row.workspace_id)), row.id, before);
  } catch {
    out.held += 1;
    return;
  }
  await withJob(scope, async (tx) => {
    const current = await loadCurrent(tx, row.id);
    if (!current || current.state !== "DELETING") return;
    await moveReplica(tx, row.id, "DELETING", "purged", { erasureVerified: true }, { opaque_provider_ref: null });
    out.purged += 1;
  });
}

/**
 * Repairs voice replicas that a request left behind. Interrupted builds become FAILED so the family can try
 * again, and their provider voice is removed. DELETING replicas are deleted at the provider and marked DELETED.
 * Logs and results carry counts only.
 */
export async function reconcileVoiceReplicas(
  opts: { buildStaleMs?: number; deleteStaleMs?: number; limit?: number } = {},
): Promise<VoiceReconcileResult> {
  const buildStaleMs = opts.buildStaleMs ?? BUILD_STALE_MS;
  const deleteStaleMs = opts.deleteStaleMs ?? DELETE_STALE_MS;
  const limit = opts.limit ?? 20;
  const rows = await withJob({ workspaceId: MAINTENANCE_WORKSPACE_ID }, async (tx) => {
    const result = await sql<StaleRow>`
      select id, workspace_id, subject_id, state
      from app.stale_voice_replicas(${Math.floor(buildStaleMs / 1000)}, ${Math.floor(deleteStaleMs / 1000)}, ${limit})
    `.execute(tx);
    return result.rows;
  });

  const out: VoiceReconcileResult = { interrupted: 0, purged: 0, orphansRemoved: 0, held: 0 };
  for (const row of rows) {
    try {
      if (row.state === "DELETING") await purge(row, out);
      else await interrupt(row, buildStaleMs, out);
    } catch {
      out.held += 1;
    }
  }
  return out;
}
