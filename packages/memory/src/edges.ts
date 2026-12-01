import { normaliseStatement } from "./text";

export type EdgeClaim = {
  key: string;
  statement: string;
  predicate: string;
  objectValue: string;
  polarity: string;
  validFrom: string | null;
  validTo: string | null;
};

export type PlannedEdge = {
  claimKey: string;
  otherKey: string;
  type: "DUPLICATE_OF" | "CONTRADICTS";
};

function overlaps(aFrom: string | null, aTo: string | null, bFrom: string | null, bTo: string | null): boolean {
  const startA = aFrom ?? "0000-01-01";
  const endA = aTo ?? "9999-12-31";
  const startB = bFrom ?? "0000-01-01";
  const endB = bTo ?? "9999-12-31";
  return startA <= endB && startB <= endA;
}

function objectKey(value: string): string {
  return value.normalize("NFC").toLowerCase().replace(/\s+/gu, " ").trim();
}

/** Duplicate and contradiction candidates. A null date is an open bound, so review can see the overlap. */
export function planClaimEdges(claims: readonly EdgeClaim[]): PlannedEdge[] {
  const edges: PlannedEdge[] = [];
  const seen = new Set<string>();
  const add = (claimKey: string, otherKey: string, type: PlannedEdge["type"]) => {
    if (claimKey === otherKey) return;
    const id = `${type}:${claimKey}:${otherKey}`;
    if (seen.has(id)) return;
    seen.add(id);
    edges.push({ claimKey, otherKey, type });
  };

  const byStatement = new Map<string, string>();
  for (const claim of claims) {
    const norm = normaliseStatement(claim.statement);
    const first = byStatement.get(norm);
    if (first && first !== claim.key) add(claim.key, first, "DUPLICATE_OF");
    else byStatement.set(norm, claim.key);
  }

  for (let i = 0; i < claims.length; i++) {
    for (let j = i + 1; j < claims.length; j++) {
      const a = claims[i]!;
      const b = claims[j]!;
      if (a.predicate !== b.predicate) continue;
      if (!overlaps(a.validFrom, a.validTo, b.validFrom, b.validTo)) continue;
      const differentObject = objectKey(a.objectValue) !== objectKey(b.objectValue);
      const opposite = a.polarity !== b.polarity;
      if (!differentObject && !opposite) continue;
      const [left, right] = a.key < b.key ? [a.key, b.key] : [b.key, a.key];
      add(left, right, "CONTRADICTS");
    }
  }
  return edges;
}
