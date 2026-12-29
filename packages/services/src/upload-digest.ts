import { sql, type Tx } from "@posthumous/db";

/**
 * Writes the server-computed checksum and size onto the blob of the caller's own open upload (migration 0064).
 * False when the upload is not theirs, not open, or the blob is no longer PENDING.
 */
export async function recordUploadDigest(tx: Tx, uploadId: string, sha256Hex: string, sizeBytes: number): Promise<boolean> {
  const found = await sql<{ ok: boolean }>`
    select app.record_upload_digest(${uploadId}::uuid, ${sha256Hex}, ${sizeBytes}) as ok
  `.execute(tx);
  return found.rows[0]?.ok === true;
}
