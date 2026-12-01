import { sql, type Tx } from "@posthumous/db";
import { MemoryError } from "./errors";

const REASON_RE = /^[a-z0-9._-]{1,64}$/;

export type TombstoneScope = { workspaceId: string; subjectId: string };

/**
 * Marks ACTIVE retrieval units of one subject TOMBSTONED when claim_ids overlaps claimIds.
 * With `withWindows`, units built from a segment that supports one of the claims go too, because a
 * segment window holds the claim's sentence with empty claim_ids. Use it when the claim text must be hidden.
 * Runs in the caller's transaction through app.tombstone_answer_units, which refuses a non-steward.
 * The caller bumps policy_epoch.
 * `reason` is a short code. It is not stored and it never carries story text.
 */
export async function tombstoneUnitsForClaims(
  tx: Tx,
  scope: TombstoneScope,
  claimIds: readonly string[],
  reason: string,
  withWindows: boolean,
): Promise<number> {
  if (!REASON_RE.test(reason)) throw new MemoryError("invalid", "tombstone_reason");
  const ids = [...new Set(claimIds)];
  if (ids.length === 0) return 0;
  const result = await sql<{ n: number }>`
    select app.tombstone_answer_units(
      ${scope.workspaceId}::uuid, ${scope.subjectId}::uuid, ${ids}::uuid[], ${withWindows}
    ) as n
  `.execute(tx);
  return Number(result.rows[0]?.n ?? 0);
}
