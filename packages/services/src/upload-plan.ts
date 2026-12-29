import { MIN_PART_BYTES } from "@posthumous/storage";

const MIB = 1024 * 1024;
const MAX_PARTS = 10_000;

/** 8 MiB: above the 5 MiB S3 minimum, and about 250 parts for the 2 GiB schema cap. */
export const DEFAULT_PART_BYTES = 8 * MIB;
/** Resumable upload links stay valid for a day, then the upload is refused. */
export const UPLOAD_TTL_MS = 24 * 60 * 60 * 1000;

export function partSizeFor(expectedBytes: number): number {
  if (Math.ceil(expectedBytes / DEFAULT_PART_BYTES) <= MAX_PARTS) return DEFAULT_PART_BYTES;
  return Math.ceil(expectedBytes / MAX_PARTS / MIB) * MIB;
}

export type PartPlan = {
  count: number;
  /** Exact byte length of one part. The last part carries the remainder, which S3 allows to be under 5 MiB. */
  sizeOf: (partNumber: number) => number;
};

export function planParts(expectedBytes: number, partSizeBytes: number): PartPlan {
  if (!Number.isSafeInteger(expectedBytes) || expectedBytes <= 0) throw new Error("expectedBytes must be a positive integer");
  if (partSizeBytes < MIN_PART_BYTES) throw new Error("partSizeBytes below the S3 minimum");
  const count = Math.ceil(expectedBytes / partSizeBytes);
  if (count > MAX_PARTS) throw new Error("too many parts");
  return {
    count,
    sizeOf(partNumber: number) {
      if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > count) throw new Error("partNumber out of range");
      return partNumber < count ? partSizeBytes : expectedBytes - (count - 1) * partSizeBytes;
    },
  };
}

function normalizeEtag(etag: string): string {
  return etag.replace(/^"+|"+$/g, "");
}

/** The client's list must name exactly the parts the server holds, with the same ETags. */
export function claimedPartsMatchListed(
  claimed: ReadonlyArray<{ partNumber: number; etag: string }>,
  listed: ReadonlyArray<{ partNumber: number; etag: string }>,
): boolean {
  if (claimed.length !== listed.length) return false;
  if (new Set(claimed.map((p) => p.partNumber)).size !== claimed.length) return false;
  const byNumber = new Map(listed.map((p) => [p.partNumber, normalizeEtag(p.etag)]));
  if (byNumber.size !== listed.length) return false;
  return claimed.every((p) => byNumber.get(p.partNumber) === normalizeEtag(p.etag));
}
