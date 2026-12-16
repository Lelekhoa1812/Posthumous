import { createHash } from "node:crypto";

const SENSITIVITY_RANK: Record<string, number> = { NORMAL: 0, RESTRICTED: 1, HIGH_RISK: 2 };

/** Highest claim sensitivity. Unknown values stay at NORMAL. */
export function maxSensitivity(values: readonly string[]): "NORMAL" | "RESTRICTED" | "HIGH_RISK" {
  let best: "NORMAL" | "RESTRICTED" | "HIGH_RISK" = "NORMAL";
  let rank = 0;
  for (const value of values) {
    const next = SENSITIVITY_RANK[value] ?? 0;
    if (next > rank) {
      rank = next;
      best = value === "HIGH_RISK" || value === "RESTRICTED" ? value : "NORMAL";
    }
  }
  return best;
}

/** sha256 of the Unicode NFC form. The stored quote stays the original string. */
export function sha256NfcHex(text: string): string {
  return createHash("sha256").update(text.normalize("NFC")).digest("hex");
}

export function unitOverlapsClaims(unitClaimIds: readonly string[], claimIds: readonly string[]): boolean {
  if (unitClaimIds.length === 0 || claimIds.length === 0) return false;
  const wanted = new Set(claimIds);
  return unitClaimIds.some((id) => wanted.has(id));
}

export type CopyUnit = { textSha256: string };

/**
 * Units whose text hash already has a vector of this model are hits. The vector itself never reaches the client:
 * a hit is copied inside the database at insert time, so the plan only needs the set of hashes that can be copied.
 */
export function planEmbeddingCopy(
  units: readonly CopyUnit[],
  copyable: ReadonlySet<string>,
): { hits: number; missIndexes: number[]; copy: boolean[] } {
  const copy: boolean[] = [];
  const missIndexes: number[] = [];
  let hits = 0;
  units.forEach((unit, index) => {
    if (copyable.has(unit.textSha256)) {
      copy.push(true);
      hits += 1;
    } else {
      copy.push(false);
      missIndexes.push(index);
    }
  });
  return { hits, missIndexes, copy };
}
