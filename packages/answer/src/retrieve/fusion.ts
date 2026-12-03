import {
  DIVERSITY_CAP,
  EN_CHARS_PER_TOKEN,
  EXACT_VECTOR_LIMIT,
  PACK_MAX,
  RESCORE_WEIGHTS,
  RRF_K,
  TOKEN_BUDGET,
  VI_CHARS_PER_TOKEN,
} from "./constants";
import { addressesSubject, foldSearch, toneContentTokens } from "./terms";
import type { RetrievalQuery } from "../types";

export type PathName = "fts" | "trigram" | "vector";

export type PathRanks = { fts?: number; trigram?: number; vector?: number };

export type FusionUnit = {
  id: string;
  unitKind: "SEGMENT_WINDOW" | "CLAIM" | "CAPTURE_ANSWER";
  sourceSegmentIds: string[];
  claimIds: string[];
  text: string;
  language: string | null;
  timeFrom: string | null;
  timeTo: string | null;
  authoredBySubject: boolean;
  score: number;
  ranks: PathRanks;
};

const VI_LETTER = /[ăâêôơưđáàảãạấầẩẫậắằẳẵặéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵ]/i;

const PATHS: PathName[] = ["fts", "trigram", "vector"];

/** Units leading a path that keep a place at the head of the pack order (see reserveChannelLeaders). */
export const CHANNEL_LEADERS = { vector: 3, fts: 2 } as const;

/**
 * Trace label. The function counts embedded packable units and applies the same cutoff.
 * A row the viewer cannot read can put the function one side of the cutoff and this label on the other.
 */
/** Short kinship words whose folded form collides with a different Vietnamese tone. */
const KINSHIP_FOLD = new Set([
  "ba",
  "ma",
  "bo",
  "me",
  "co",
  "ong",
  "chi",
  "anh",
  "em",
  "di",
  "cha",
  "noi",
  "ngoai",
  "bac",
  "chu",
  "cu",
  "cau",
  "mo",
]);

export function kinshipToneTokens(query: RetrievalQuery): string[] {
  return toneContentTokens(query.raw).filter((token) => {
    const folded = foldSearch(token);
    return folded.length >= 2 && folded.length <= 6 && KINSHIP_FOLD.has(folded);
  });
}

/**
 * True when a unit reaches the query only through a wrong-tone form of a short kinship-like word.
 * "ba" (three) is a decoy for "bà" (grandmother). A unit that holds the toned word, holds neither form,
 * or shares another query term is kept: "nói" in "Mai Linh nói mình sinh ở đâu?" must not force every unit to say "nói".
 * English units are never gated: "me", "ma", "co" are English words there.
 */
export function toneCollisionOnly(
  unit: { text: string; language: string | null },
  tokens: string[],
  terms: string[],
): boolean {
  if (tokens.length === 0 || unit.language === "en") return false;
  const words = textWords(unit.text);
  const folded = new Set([...words].map((word) => foldSearch(word)));
  const exact = tokens.map((token) => token.normalize("NFC").toLowerCase());
  if (exact.some((token) => words.has(token))) return false;
  const collisionFolds = new Set(exact.map((token) => foldSearch(token)));
  if (![...collisionFolds].some((fold) => folded.has(fold))) return false;
  const others = terms.map((term) => foldSearch(term)).filter((term) => term.length >= 2 && !collisionFolds.has(term));
  return !others.some((term) => folded.has(term));
}

function textWords(text: string): Set<string> {
  return new Set(
    text
      .normalize("NFC")
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((word) => word.length > 0),
  );
}

/**
 * Place the best visible unit for the other side of an approved contradiction next to its sibling.
 * A claim with no visible unit is left out. The caller must not mark that conflict.
 */
export function insertContradictionSiblings<T extends FusionUnit>(
  ranked: T[],
  conflicts: Array<[string, string]>,
  pool: T[],
): T[] {
  const topClaims = new Set(ranked.slice(0, 30).flatMap((unit) => unit.claimIds));
  const byClaim = new Map<string, T[]>();
  for (const unit of pool) {
    for (const claimId of unit.claimIds) {
      const list = byClaim.get(claimId) ?? [];
      list.push(unit);
      byClaim.set(claimId, list);
    }
  }
  const order = [...ranked];
  const scored = new Map(ranked.map((unit) => [unit.id, unit]));
  for (const [left, right] of conflicts) {
    const trigger = topClaims.has(left) ? left : topClaims.has(right) ? right : null;
    if (!trigger) continue;
    const missing = trigger === left ? right : left;
    const options = byClaim.get(missing) ?? [];
    if (options.length === 0) continue;
    const best = [...options].sort((a, b) => {
      const scoreA = scored.get(a.id)?.score ?? a.score;
      const scoreB = scored.get(b.id)?.score ?? b.score;
      if (scoreB !== scoreA) return scoreB - scoreA;
      if (a.unitKind !== b.unitKind) return a.unitKind === "SEGMENT_WINDOW" ? -1 : 1;
      return a.id.localeCompare(b.id);
    })[0];
    if (!best) continue;
    const placed = scored.get(best.id) ?? best;
    const existing = order.findIndex((unit) => unit.id === placed.id);
    if (existing >= 0) order.splice(existing, 1);
    const triggerAt = order.findIndex((unit) => unit.claimIds.includes(trigger));
    order.splice(triggerAt + 1, 0, placed);
    topClaims.add(missing);
  }
  return order;
}

export function selectVectorMode(authorizedCount: number, hasEmbedding: boolean): "exact" | "hnsw" | "skipped" {
  if (!hasEmbedding) return "skipped";
  if (authorizedCount <= EXACT_VECTOR_LIMIT) return "exact";
  return "hnsw";
}

/** 1-based reciprocal rank fusion. A unit keeps the best (lowest) rank it earned on each path. */
export function reciprocalRankFusion(
  paths: Array<{ name: PathName; ids: string[] }>,
  k = RRF_K,
): Map<string, { score: number; ranks: PathRanks }> {
  const acc = new Map<string, { score: number; ranks: PathRanks }>();
  for (const path of paths) {
    path.ids.forEach((id, index) => {
      const rank = index + 1;
      const cur = acc.get(id) ?? { score: 0, ranks: {} };
      cur.score += 1 / (k + rank);
      const prev = cur.ranks[path.name];
      if (prev == null || rank < prev) cur.ranks[path.name] = rank;
      acc.set(id, cur);
    });
  }
  return acc;
}

export function compareScore(a: { score: number; id: string }, b: { score: number; id: string }): number {
  if (a.score !== b.score) return b.score - a.score;
  if (a.id < b.id) return -1;
  if (a.id > b.id) return 1;
  return 0;
}

function day(value: string | null): string | null {
  if (!value) return null;
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(value);
  return match?.[1] ?? null;
}

const OPEN_START = "0001-01-01";
const OPEN_END = "9999-12-31";

/**
 * Closed overlap. A missing start is open toward the past. A missing end is open toward the future.
 * A side with neither bound does not overlap.
 */
export function rangesOverlap(
  qFrom: string | null,
  qTo: string | null,
  uFrom: string | null,
  uTo: string | null,
): boolean {
  const qStart = day(qFrom);
  const qEnd = day(qTo);
  const uStart = day(uFrom);
  const uEnd = day(uTo);
  if (!qStart && !qEnd) return false;
  if (!uStart && !uEnd) return false;
  return (qStart ?? OPEN_START) <= (uEnd ?? OPEN_END) && (uStart ?? OPEN_START) <= (qEnd ?? OPEN_END);
}

function toneExactFactor(query: RetrievalQuery, text: string): number {
  const tokens = [...new Set([...toneContentTokens(query.raw), ...toneContentTokens(query.normalized)])];
  if (tokens.length === 0) return 1;
  const words = new Set(text.normalize("NFC").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((tok) => tok.length > 0));
  return tokens.every((tok) => words.has(tok)) ? RESCORE_WEIGHTS.toneExact : 1;
}

export function rescoreUnits(units: FusionUnit[], query: RetrievalQuery): FusionUnit[] {
  const addressed = addressesSubject(query.raw) || addressesSubject(query.normalized);
  return units
    .map((unit) => {
      let factor = 1;
      if (addressed && unit.authoredBySubject) factor *= RESCORE_WEIGHTS.subjectAuthoredWhenAddressed;
      if (rangesOverlap(query.timeFrom, query.timeTo, unit.timeFrom, unit.timeTo)) factor *= RESCORE_WEIGHTS.timeOverlap;
      factor *= toneExactFactor(query, unit.text);
      return { ...unit, claimIds: [...unit.claimIds], sourceSegmentIds: [...unit.sourceSegmentIds], ranks: { ...unit.ranks }, score: unit.score * factor };
    })
    .sort(compareScore);
}

function bestRanks(a: PathRanks, b: PathRanks): PathRanks {
  const out: PathRanks = {};
  for (const key of PATHS) {
    const left = a[key];
    const right = b[key];
    if (left == null && right == null) continue;
    if (left == null) out[key] = right;
    else if (right == null) out[key] = left;
    else out[key] = Math.min(left, right);
  }
  return out;
}

/**
 * When a CLAIM unit and a SEGMENT_WINDOW unit share a source segment, keep the window.
 * The window takes the claim ids and the better score and rank. The claim unit is removed.
 */
export function collapseClaimsIntoWindows(units: FusionUnit[]): FusionUnit[] {
  const clones = units.map((unit) => ({
    ...unit,
    claimIds: [...unit.claimIds],
    sourceSegmentIds: [...unit.sourceSegmentIds],
    ranks: { ...unit.ranks },
  }));
  const windowBySegment = new Map<string, FusionUnit>();
  for (const unit of clones) {
    if (unit.unitKind !== "SEGMENT_WINDOW") continue;
    for (const segmentId of unit.sourceSegmentIds) {
      const current = windowBySegment.get(segmentId);
      if (!current || unit.score > current.score) windowBySegment.set(segmentId, unit);
    }
  }
  const dropped = new Set<string>();
  for (const unit of clones) {
    if (unit.unitKind !== "CLAIM" || dropped.has(unit.id)) continue;
    let target: FusionUnit | undefined;
    for (const segmentId of unit.sourceSegmentIds) {
      const window = windowBySegment.get(segmentId);
      if (window && window.id !== unit.id && (!target || window.score > target.score)) target = window;
    }
    if (!target) continue;
    // A higher-scoring claim is an independent contributor voice. Keep that unit.
    if (unit.score > target.score) continue;
    target.claimIds = [...new Set([...target.claimIds, ...unit.claimIds])];
    if (unit.score > target.score) target.score = unit.score;
    target.ranks = bestRanks(target.ranks, unit.ranks);
    dropped.add(unit.id);
  }
  return clones.filter((unit) => !dropped.has(unit.id)).sort(compareScore);
}

/**
 * Rank fusion rewards a unit that is moderately placed on several paths over one that is first on a single path. On
 * transcripts the vector path often finds the right window at rank 1 to 6 while the lexical path misses it (the
 * question says "finally flew", the record says "launched"), and fusion then pushes it past the token budget.
 * Units that lead a path keep a place at the head of the list: vector rank <= `vector` or full-text rank <= `fts`.
 * The promoted units keep their fused order, then the rest follow in theirs. Nothing is added or removed.
 */
export function reserveChannelLeaders<T extends { ranks: PathRanks }>(units: T[], leaders: { vector: number; fts: number } = CHANNEL_LEADERS): T[] {
  const lead: T[] = [];
  const rest: T[] = [];
  for (const unit of units) {
    const vector = unit.ranks.vector;
    const fts = unit.ranks.fts;
    if ((vector != null && vector <= leaders.vector) || (fts != null && fts <= leaders.fts)) lead.push(unit);
    else rest.push(unit);
  }
  return [...lead, ...rest];
}

/** Keep at most `cap` units per asset. Input order is rank order. Units over the cap are skipped. */
export function applyDiversity<T extends { assetId: string }>(units: T[], cap = DIVERSITY_CAP): T[] {
  const counts = new Map<string, number>();
  const kept: T[] = [];
  for (const unit of units) {
    const seen = counts.get(unit.assetId) ?? 0;
    if (seen >= cap) continue;
    counts.set(unit.assetId, seen + 1);
    kept.push(unit);
  }
  return kept;
}

export function estimateTokens(text: string, language: string | null): number {
  if (text.length === 0) return 0;
  const vi = language === "vi" || language === "mixed" || (language !== "en" && VI_LETTER.test(text));
  return Math.ceil(text.length / (vi ? VI_CHARS_PER_TOKEN : EN_CHARS_PER_TOKEN));
}

/**
 * Take units in rank order up to `max`, stopping when the next unit would pass the token budget.
 * A later smaller unit does not jump a unit that does not fit.
 */
export function packUnits<T extends { text: string; language: string | null }>(
  ranked: T[],
  opts?: { budget?: number; max?: number },
): { packed: T[]; tokenEstimate: number } {
  const budget = opts?.budget ?? TOKEN_BUDGET;
  const max = opts?.max ?? PACK_MAX;
  const packed: T[] = [];
  let tokenEstimate = 0;
  for (const unit of ranked) {
    if (packed.length >= max) break;
    const cost = estimateTokens(unit.text, unit.language);
    // A long segment that does not fit is skipped, not a stop: a shorter one further down may still fit.
    if (tokenEstimate + cost > budget) continue;
    packed.push(unit);
    tokenEstimate += cost;
  }
  return { packed, tokenEstimate };
}
