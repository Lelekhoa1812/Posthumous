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
 * Units whose text hash already has a vector of this model are hits.
 * A prior vector with the wrong width is a miss.
 */
export function planEmbeddingCopy(
  units: readonly CopyUnit[],
  priors: ReadonlyMap<string, readonly number[]>,
  dimensions: number,
): { hits: number; missIndexes: number[]; vectors: (number[] | null)[] } {
  const vectors: (number[] | null)[] = [];
  const missIndexes: number[] = [];
  let hits = 0;
  units.forEach((unit, index) => {
    const prior = priors.get(unit.textSha256);
    if (prior && prior.length === dimensions && prior.every((value) => Number.isFinite(value))) {
      vectors.push([...prior]);
      hits += 1;
    } else {
      vectors.push(null);
      missIndexes.push(index);
    }
  });
  return { hits, missIndexes, vectors };
}
