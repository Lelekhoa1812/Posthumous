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
import { addressesSubject, toneContentTokens } from "./terms";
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

/**
 * Trace label. The function counts embedded packable units and applies the same cutoff.
 * A row the viewer cannot read can put the function one side of the cutoff and this label on the other.
 */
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

/** Closed overlap. A missing bound on one side copies the bound that is present, so a single date is a point. */
export function rangesOverlap(
  qFrom: string | null,
  qTo: string | null,
  uFrom: string | null,
  uTo: string | null,
): boolean {
  const left0 = day(qFrom) ?? day(qTo);
  const left1 = day(qTo) ?? day(qFrom);
  const right0 = day(uFrom) ?? day(uTo);
  const right1 = day(uTo) ?? day(uFrom);
  if (!left0 || !left1 || !right0 || !right1) return false;
  return left0 <= right1 && right0 <= left1;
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
    target.claimIds = [...new Set([...target.claimIds, ...unit.claimIds])];
    if (unit.score > target.score) target.score = unit.score;
    target.ranks = bestRanks(target.ranks, unit.ranks);
    dropped.add(unit.id);
  }
  return clones.filter((unit) => !dropped.has(unit.id)).sort(compareScore);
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
    if (tokenEstimate + cost > budget) break;
    packed.push(unit);
    tokenEstimate += cost;
  }
  return { packed, tokenEstimate };
}
