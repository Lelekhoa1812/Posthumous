/**
 * Two-hop answer pack.
 *
 * A two-part question ("Who was the card written for, and when was that person born?") names a person only
 * through its first part. The first hop finds the card ("For Thu Hà"); this module takes the hop pack found by the
 * second retrieval and merges it into one answer pack, tagging every unit and claim with the hop it came from so the
 * planner, verifier and renderer can cite both hops.
 *
 * Citation metadata is built by code, never by a model. Every citation points at a unit that this viewer may see;
 * nothing here widens access scope.
 */
import { fold } from "./text";
import type { EvidencePack, EvidenceUnit, PackedClaim, Proposition } from "./types";

/** Which retrieval hop a unit or claim came from. */
export type Hop = "first" | "second";

/** A citation to one evidence unit, tagged with the hop it came from. */
export type HopCitation = {
  unitId: string;
  segmentId: string;
  assetId: string;
  version: number;
  hop: Hop;
  quote: string;
  charStart: number | null;
  charEnd: number | null;
};

/** A verified proposition enriched with server-built citations for both hops. */
export type CitedProposition = Proposition & {
  citations: HopCitation[];
};

/** The merged two-hop pack. Units and claims carry their hop origin; citations are derivable from them. */
export type TwoHopPack = {
  snapshotId: string;
  units: Array<EvidenceUnit & { hop: Hop }>;
  claims: Array<PackedClaim & { hop: Hop }>;
  conflicts: Array<[string, string]>;
  tokenEstimate: number;
  /** Unit ids that exist only in the second hop, in merge order. */
  secondHopUnits: string[];
};

/** How many first-hop units are scanned for names when no explicit names are given. */
export const HOP_SOURCE_UNITS = 3;

/** A citation built from one support entry of a proposition, tagged with the unit's hop. */
export function citation(support: { unitId: string; quote: string }, units: ReadonlyMap<string, EvidenceUnit & { hop: Hop }>): HopCitation | null {
  const unit = units.get(support.unitId);
  if (!unit) return null;
  const start = indexOf(unit.text, support.quote);
  return {
    unitId: unit.unitId,
    segmentId: unit.segmentId,
    assetId: unit.assetId,
    version: unit.segmentVersion,
    hop: unit.hop,
    quote: support.quote,
    charStart: start,
    charEnd: start === null ? null : start + support.quote.length,
  };
}

function indexOf(text: string, quote: string): number | null {
  const folded = fold(text);
  const needle = fold(quote);
  if (!needle) return null;
  const at = folded.indexOf(needle);
  return at === -1 ? null : at;
}

/**
 * Merge the second-hop pack into the first, tagging every unit and claim with its hop origin. Units and segments
 * already in the first pack are not duplicated. Claims and conflicts are carried over only when their units are
 * present in the merged pack.
 */
export function mergeTwoHopPacks(first: EvidencePack, second: EvidencePack): TwoHopPack {
  const units = new Map<string, EvidenceUnit & { hop: Hop }>();
  const segments = new Set<string>();
  const order: string[] = [];

  for (const unit of first.units) {
    const tagged = { ...unit, hop: "first" as const };
    units.set(unit.unitId, tagged);
    segments.add(unit.segmentId);
    order.push(unit.unitId);
  }

  const secondHopUnits: string[] = [];
  for (const unit of second.units) {
    if (units.has(unit.unitId) || segments.has(unit.segmentId)) continue;
    const tagged = { ...unit, hop: "second" as const };
    units.set(unit.unitId, tagged);
    segments.add(unit.segmentId);
    order.push(unit.unitId);
    secondHopUnits.push(unit.unitId);
  }

  const unitList = order.map((id) => units.get(id)!);

  const firstClaimIds = new Set(first.claims.map((claim) => claim.claimId));
  const presentUnitIds = new Set(unitList.map((unit) => unit.unitId));
  const claims: Array<PackedClaim & { hop: Hop }> = [];
  const seenClaims = new Set<string>();
  for (const claim of first.claims) {
    if (claim.segmentIds.some((segmentId) => segments.has(segmentId)) && !seenClaims.has(claim.claimId)) {
      claims.push({ ...claim, hop: "first" as const });
      seenClaims.add(claim.claimId);
    }
  }
  for (const claim of second.claims) {
    if (claim.claimId in firstClaimIds) continue;
    if (claim.segmentIds.some((segmentId) => segments.has(segmentId)) && !seenClaims.has(claim.claimId)) {
      claims.push({ ...claim, hop: "second" as const });
      seenClaims.add(claim.claimId);
    }
  }

  const known = new Set(claims.map((claim) => claim.claimId));
  const pairs = new Set(first.conflicts.map(([a, b]) => `${a}|${b}`));
  const conflicts: Array<[string, string]> = [...first.conflicts];
  for (const [a, b] of second.conflicts) {
    if (known.has(a) && known.has(b) && !pairs.has(`${a}|${b}`)) {
      conflicts.push([a, b]);
      pairs.add(`${a}|${b}`);
    }
  }

  const extraTokens = secondHopUnits.reduce(
    (sum, id) => sum + Math.ceil(units.get(id)!.text.length / 4),
    0,
  );

  return {
    snapshotId: first.snapshotId,
    units: unitList,
    claims,
    conflicts,
    tokenEstimate: first.tokenEstimate + extraTokens,
    secondHopUnits,
  };
}

/**
 * Attach server-built citations to a proposition's support entries, tagged by hop. Support entries whose unit is
 * absent from the pack are dropped; the proposition keeps its original id, text and claim ids.
 */
export function citeProposition(proposition: Proposition, pack: TwoHopPack): CitedProposition {
  const units = new Map(pack.units.map((unit) => [unit.unitId, unit]));
  const citations: HopCitation[] = [];
  for (const support of proposition.support) {
    const c = citation(support, units);
    if (c) citations.push(c);
  }
  return { ...proposition, citations };
}

/**
 * The units a citation set touches, grouped by hop, in pack order. Useful for rendering "cited in the card" and
 * "cited in the birth record" separately.
 */
export function unitsByHop(citations: readonly HopCitation[], pack: TwoHopPack): { first: EvidenceUnit[]; second: EvidenceUnit[] } {
  const units = new Map(pack.units.map((unit) => [unit.unitId, unit]));
  const cited = new Set(citations.map((c) => c.unitId));
  const first: EvidenceUnit[] = [];
  const second: EvidenceUnit[] = [];
  for (const unit of pack.units) {
    if (!cited.has(unit.unitId)) continue;
    (unit.hop === "first" ? first : second).push(unit);
  }
  return { first, second };
}
