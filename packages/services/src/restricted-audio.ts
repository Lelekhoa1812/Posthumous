import { sql, type Tx } from "@posthumous/db";

/** Times of the segments of one recording whose words a listener must not hear. Null times: place unknown. */
export type RestrictedAudioRange = { startMs: number | null; endMs: number | null };

/** Every restricted segment of the asset, whether or not the caller can see that segment (migration 0062). */
export async function restrictedAudioRanges(tx: Tx, workspaceId: string, subjectId: string, assetId: string): Promise<RestrictedAudioRange[]> {
  const found = await sql<{ start_ms: string | number | null; end_ms: string | number | null }>`
    select start_ms, end_ms from app.restricted_audio(${workspaceId}::uuid, ${subjectId}::uuid, ${assetId}::uuid)
  `.execute(tx);
  return found.rows.map((row) => ({
    startMs: row.start_ms == null ? null : Number(row.start_ms),
    endMs: row.end_ms == null ? null : Number(row.end_ms),
  }));
}

/**
 * True when playing [startMs, endMs] could include restricted words. Without both times the whole recording is
 * played, and a restricted segment without times could be anywhere in it: both cases block.
 */
export function audioBlocked(ranges: readonly RestrictedAudioRange[], startMs: number | undefined, endMs: number | undefined): boolean {
  if (ranges.length === 0) return false;
  if (startMs === undefined || endMs === undefined || endMs <= startMs) return true;
  return ranges.some((range) => range.startMs == null || range.endMs == null || (range.startMs < endMs && range.endMs > startMs));
}
