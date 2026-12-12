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

/**
 * Duplicate and contradiction candidates for review. A null date is an open bound, so review can see the overlap.
 * Critique M3-12 proposed blocking contradiction when a time is unresolved. That would drop the conflicts that matter
 * most: one-off facts such as born_in carry no span, and "born 1948" against a cousin's "born 1949" must still surface.
 */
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

  // Pair only within a predicate: the cost follows the largest predicate group, not the whole subject.
  const byPredicate = new Map<string, EdgeClaim[]>();
  for (const claim of claims) {
    const group = byPredicate.get(claim.predicate) ?? [];
    group.push(claim);
    byPredicate.set(claim.predicate, group);
  }
  for (const group of byPredicate.values()) {
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const a = group[i]!;
        const b = group[j]!;
        if (!overlaps(a.validFrom, a.validTo, b.validFrom, b.validTo)) continue;
        // Same thing, said and denied: a conflict. Two different things both said (born 1948, born 1949): a
        // conflict for review. A different thing denied ("calls Hòa husband", "does not call Hòa child") agrees, so
        // it is not flagged (talk QA 2026-12-12: the wedding letter flagged itself).
        const sameObject = objectKey(a.objectValue) === objectKey(b.objectValue);
        const opposite = a.polarity !== b.polarity;
        const conflict = sameObject ? opposite : a.polarity === "POSITIVE" && b.polarity === "POSITIVE";
        if (!conflict) continue;
        const [left, right] = a.key < b.key ? [a.key, b.key] : [b.key, a.key];
        add(left, right, "CONTRADICTS");
      }
    }
  }
  return edges;
}
