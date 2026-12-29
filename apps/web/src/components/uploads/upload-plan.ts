/** Pure helpers for the browser upload. They mirror the server's part plan in packages/services/src/upload-plan.ts. */

export type UploadKind = "AUDIO" | "VIDEO" | "IMAGE" | "DOCUMENT" | "OTHER";

export const MAX_BROWSER_UPLOAD_BYTES = 2_147_483_648;

export function kindForMime(mime: string): UploadKind {
  const value = mime.toLowerCase();
  if (value.startsWith("audio/")) return "AUDIO";
  if (value.startsWith("video/")) return "VIDEO";
  if (value.startsWith("image/")) return "IMAGE";
  if (value === "application/pdf" || value.startsWith("text/")) return "DOCUMENT";
  return "OTHER";
}

export function partCount(expectedBytes: number, partSizeBytes: number): number {
  return Math.ceil(expectedBytes / partSizeBytes);
}

/** Byte range of one part, 1-based. The last part is the remainder. */
export function partRange(expectedBytes: number, partSizeBytes: number, partNumber: number): { start: number; end: number } {
  const start = (partNumber - 1) * partSizeBytes;
  return { start, end: Math.min(expectedBytes, start + partSizeBytes) };
}

/** Parts still to send, given what the server already holds. A part counts only when its size matches exactly. */
export function missingParts(
  expectedBytes: number,
  partSizeBytes: number,
  listed: ReadonlyArray<{ partNumber: number; size: number }>,
): number[] {
  const held = new Map(listed.map((p) => [p.partNumber, p.size]));
  const missing: number[] = [];
  for (let n = 1; n <= partCount(expectedBytes, partSizeBytes); n += 1) {
    const { start, end } = partRange(expectedBytes, partSizeBytes, n);
    if (held.get(n) !== end - start) missing.push(n);
  }
  return missing;
}

/** Stable, key-safe value for the stored resume entry and the idempotency key. */
export function resumeKey(subjectId: string, file: { name: string; size: number; lastModified: number }): string {
  const name = file.name.replace(/[^A-Za-z0-9_-]+/g, "-").slice(0, 40);
  return `ph-upload:${subjectId}:${file.size}:${file.lastModified}:${name}`;
}
