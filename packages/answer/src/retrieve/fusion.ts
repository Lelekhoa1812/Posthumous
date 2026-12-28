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
import { isContextDependent, isMoreRequest, retrievalText, type PriorTurn } from "../context";
import { addressesSubject, foldSearch, toneContentTokens } from "./terms";
import type { Locale, RetrievalQuery } from "../types";

export type PathName = "fts" | "trigram" | "vector";

export type PathRanks = { fts?: number; trigram?: number; vector?: number };

export type FusionUnit = {
  id: string;
  unitKind: "SEGMENT_WINDOW" | "CLAIM" | "CAPTURE_ANSWER";
  sourceSegmentIds: string[];
  claimIds: string[];
  text: string;
  /** Optional contextual header indexed alongside `text` (interviewer or capture prompt). */
  contextHeader?: string | null;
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
export const CHANNEL_LEADERS = { vector: 3, fts: 4 } as const;
/** Vector leader slots when an English query has at most 3 non-stopword lexical tokens. */
export const SPARSE_LEXICAL_VECTOR_LEADERS = 6;
export const SPARSE_LEXICAL_TOKEN_MAX = 3;

/** Higher per-asset cap when the authorised corpus has at most 12 distinct assets (e.g. one oral history). */
export const SMALL_CORPUS_ASSET_LIMIT = 12;
export const SMALL_CORPUS_DIVERSITY_CAP = 5;

export type RewritePaths = {
  paths: Array<{ name: PathName; ids: string[] }>;
  /** Optional weight multiplier for this rewrite's RRF contribution (default 1). */
  weight?: number;
};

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
  unit: { text: string; contextHeader?: string | null; language: string | null },
  tokens: string[],
  terms: string[],
): boolean {
  if (tokens.length === 0 || unit.language === "en") return false;
  const combined = unit.contextHeader ? `${unit.contextHeader} ${unit.text}` : unit.text;
  const words = textWords(combined);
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

/**
 * Multi-rewrite reciprocal rank fusion (G1). Fuses candidate rankings from multiple query
 * formulations (for example, raw follow-up turn plus history-anchored rewrite) by summing
 * weighted 1/(k + rank) scores and preserving the best (lowest) rank earned on each path.
 */
export function fuseMultiRewrite(
  rewrites: readonly RewritePaths[],
  k = RRF_K,
): Map<string, { score: number; ranks: PathRanks }> {
  const acc = new Map<string, { score: number; ranks: PathRanks }>();
  for (const rewrite of rewrites) {
    const weight = rewrite.weight ?? 1;
    if (!Number.isFinite(weight) || weight <= 0) continue;
    const single = reciprocalRankFusion(rewrite.paths, k);
    for (const [id, entry] of single) {
      const cur = acc.get(id) ?? { score: 0, ranks: {} };
      cur.score += entry.score * weight;
      cur.ranks = bestRanks(cur.ranks, entry.ranks);
      acc.set(id, cur);
    }
  }
  return acc;
}

/**
 * Query formulations for multi-rewrite retrieval (G1). When a turn is context-dependent and
 * conversation history exists, return both the raw turn and the history-anchored rewrite so
 * RRF fuses hits from each. Independent turns return `[raw]` unchanged.
 */
export function buildContextRewrites(raw: string, history: readonly PriorTurn[], locale: Locale): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (history.length === 0 || !isContextDependent(trimmed, locale, history)) return [trimmed];
  const anchored = retrievalText(trimmed, history, locale).trim();
  const rewrites = [trimmed];
  if (anchored && anchored !== trimmed) rewrites.push(anchored);
  // "When was she born?" after "Who is her daughter?": the name is in the answer, not the question. The answer's own
  // words find the story it came from, so a follow-up can read on in it (talk QA 2026-12-12, mt-04-t2).
  const last = history.at(-1);
  if (last && last.answer.length > 0 && !last.cut && !isMoreRequest(trimmed)) {
    const said = last.answer.join(" ").replace(/\s+/g, " ").trim().slice(0, 200);
    if (said) rewrites.push(`${said} ${trimmed}`);
  }
  return rewrites;
}

/**
 * Channel leader slots for `reserveChannelLeaders`. Standalone English questions with very few
 * discriminating lexical tokens (e.g. "How did you describe the two of you in that moment?"),
 * and non-English / mixed-language questions that may retrieve cross-lingual records via embeddings,
 * promote more vector leaders (6 vs 3).
 */
export function channelLeadersFor(query: RetrievalQuery, lexical: string): { vector: number; fts: number } {
  if (query.language !== "en") {
    return { vector: SPARSE_LEXICAL_VECTOR_LEADERS, fts: CHANNEL_LEADERS.fts };
  }
  const tokens = lexical
    .split(/\s+/)
    .map((word) => word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
    .filter((word) => word.length >= 2);
  if (tokens.length <= SPARSE_LEXICAL_TOKEN_MAX) {
    return { vector: SPARSE_LEXICAL_VECTOR_LEADERS, fts: CHANNEL_LEADERS.fts };
  }
  return CHANNEL_LEADERS;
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

/** Minimum candidate pool size before IDF rare-term rescoring activates. */
const IDF_MIN_POOL = 5;
/** Terms appearing in more than 40% of candidate units (e.g. the subject's own name) are treated as non-discriminating. */
const IDF_MAX_DF_RATIO = 0.4;
/** Maximum multiplicative boost for the strongest rare-term match in the candidate pool. */
const IDF_MAX_BOOST = 0.9;
/** Fair channel-parity multiplier for cross-lingual vector-only hits that cannot match lexical FTS/trigram across languages. */
const CROSS_LINGUAL_VECTOR_FACTOR = 1.65;

function foldedWords(text: string): Set<string> {
  return new Set(
    foldSearch(text)
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length >= 2),
  );
}

/** Matches an exact folded token or a simple English inflectional stem (e.g. "retire" <-> "retired"). */
function hasTermOrStem(words: Set<string>, term: string): boolean {
  if (words.has(term)) return true;
  if (term.length < 4 || !/^[a-z]+$/.test(term)) return false;
  const stem = term.endsWith("e") ? term.slice(0, -1) : term;
  if (stem.length < 4) return false;
  for (const word of words) {
    if (word.startsWith(stem) && word.length <= stem.length + 4) return true;
  }
  return false;
}

/** Function/scaffolding words that must never receive rare-term IDF boosts. */
const IDF_STOP = new Set([
  "a", "about", "after", "all", "also", "am", "an", "and", "any", "are", "as", "at", "be", "been", "before",
  "being", "but", "by", "can", "could", "did", "do", "does", "doing", "done", "for", "from", "had", "has",
  "have", "he", "her", "here", "him", "his", "how", "if", "in", "into", "is", "it", "its", "just", "me",
  "my", "not", "of", "on", "or", "our", "out", "said", "say", "she", "should", "so", "some", "than", "that",
  "the", "their", "them", "then", "there", "these", "they", "this", "those", "to", "up", "us", "very", "was",
  "we", "were", "what", "when", "where", "which", "who", "whom", "why", "will", "with", "would", "you", "your",
  "nao", "vao", "gi", "cua", "la", "va", "hay", "dau", "khi", "the", "sao", "cac", "nhung", "duoc", "voi",
  "cho", "trong", "tu", "den", "nay", "do", "ve", "nhu", "cung", "roi", "chua", "chang", "khong", "co", "ai",
  "toi", "da", "dang", "se", "de", "ma", "thi", "neu", "vi", "nen",
]);

function rareTermIdfBoosts(units: readonly FusionUnit[], query: RetrievalQuery): number[] {
  const boosts = new Array<number>(units.length).fill(1);
  if (units.length < IDF_MIN_POOL || query.terms.length === 0) return boosts;
  const terms = [...new Set(query.terms.map((term) => foldSearch(term)).filter((term) => term.length >= 2 && !IDF_STOP.has(term)))];
  if (terms.length === 0) return boosts;
  const unitWords = units.map((unit) => foldedWords(unit.contextHeader ? `${unit.contextHeader} ${unit.text}` : unit.text));
  const discriminating: Array<{ term: string; idf: number }> = [];
  for (const term of terms) {
    let df = 0;
    for (const words of unitWords) {
      if (hasTermOrStem(words, term)) df += 1;
    }
    if (df > 0 && df / units.length <= IDF_MAX_DF_RATIO) {
      discriminating.push({ term, idf: Math.log((units.length + 1) / (df + 1)) });
    }
  }
  if (discriminating.length === 0) return boosts;
  const raw = unitWords.map((words) => {
    let sum = 0;
    for (const item of discriminating) {
      if (hasTermOrStem(words, item.term)) sum += item.idf;
    }
    return sum;
  });
  const maxMatched = Math.max(...raw);
  if (maxMatched <= 0) return boosts;
  for (let i = 0; i < units.length; i += 1) {
    const score = raw[i] ?? 0;
    if (score > 0) boosts[i] = 1 + IDF_MAX_BOOST * (score / maxMatched);
  }
  return boosts;
}

function isCrossLingualVectorOnly(unit: FusionUnit, query: RetrievalQuery): boolean {
  if (query.language !== "en" && query.language !== "vi") return false;
  if (unit.language !== "en" && unit.language !== "vi") return false;
  return unit.language !== query.language && unit.ranks.vector != null && unit.ranks.fts == null && unit.ranks.trigram == null;
}

export function rescoreUnits(units: FusionUnit[], query: RetrievalQuery): FusionUnit[] {
  const addressed = addressesSubject(query.raw) || addressesSubject(query.normalized);
  const idfBoosts = rareTermIdfBoosts(units, query);
  return units
    .map((unit, index) => {
      let factor = idfBoosts[index] ?? 1;
      if (addressed && unit.authoredBySubject) factor *= RESCORE_WEIGHTS.subjectAuthoredWhenAddressed;
      if (rangesOverlap(query.timeFrom, query.timeTo, unit.timeFrom, unit.timeTo)) factor *= RESCORE_WEIGHTS.timeOverlap;
      if (isCrossLingualVectorOnly(unit, query)) factor *= CROSS_LINGUAL_VECTOR_FACTOR;
      const searchable = unit.contextHeader ? `${unit.contextHeader} ${unit.text}` : unit.text;
      factor *= toneExactFactor(query, searchable);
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
 * When multiple CLAIM units outrank their window (or have no window) on the same primary segment,
 * keep only the highest-scoring claim and fold the duplicate claims' ids and best ranks into it.
 */
export function collapseClaimsIntoWindows(units: FusionUnit[]): FusionUnit[] {
  const clones = units
    .map((unit) => ({
      ...unit,
      claimIds: [...unit.claimIds],
      sourceSegmentIds: [...unit.sourceSegmentIds],
      ranks: { ...unit.ranks },
    }))
    .sort(compareScore);
  const windowBySegment = new Map<string, FusionUnit>();
  for (const unit of clones) {
    if (unit.unitKind !== "SEGMENT_WINDOW") continue;
    for (const segmentId of unit.sourceSegmentIds) {
      const current = windowBySegment.get(segmentId);
      if (!current || unit.score > current.score) windowBySegment.set(segmentId, unit);
    }
  }
  const topClaimBySegment = new Map<string, FusionUnit>();
  const dropped = new Set<string>();
  for (const unit of clones) {
    if (unit.unitKind !== "CLAIM" || dropped.has(unit.id)) continue;
    let target: FusionUnit | undefined;
    for (const segmentId of unit.sourceSegmentIds) {
      const window = windowBySegment.get(segmentId);
      if (window && window.id !== unit.id && (!target || window.score > target.score)) target = window;
    }
    if (target && unit.score <= target.score) {
      target.claimIds = [...new Set([...target.claimIds, ...unit.claimIds])];
      target.ranks = bestRanks(target.ranks, unit.ranks);
      dropped.add(unit.id);
      continue;
    }
    // A higher-scoring claim is an independent voice, but secondary claims for the same primary
    // segment fold into that top claim so duplicate claims cannot flood channel-leader ranks.
    const primarySegment = unit.sourceSegmentIds[0];
    if (primarySegment) {
      const top = topClaimBySegment.get(primarySegment);
      if (top) {
        top.claimIds = [...new Set([...top.claimIds, ...unit.claimIds])];
        top.ranks = bestRanks(top.ranks, unit.ranks);
        dropped.add(unit.id);
      } else {
        topClaimBySegment.set(primarySegment, unit);
      }
    }
  }
  return clones.filter((unit) => !dropped.has(unit.id)).sort(compareScore);
}

/**
 * Re-index sparse vector and full-text ranks densely (1, 2, 3, …) per distinct primary segment after
 * collapsing CLAIM units into SEGMENT_WINDOWs so multiple units from the same segment do not consume
 * multiple channel-leader slots.
 */
export function compactPathRanks<T extends { id?: string; sourceSegmentIds?: readonly string[]; ranks: PathRanks }>(units: T[]): T[] {
  const out = units.map((unit) => ({ ...unit, ranks: { ...unit.ranks } }));
  for (const path of ["vector", "fts"] as const) {
    const ranked = out
      .map((unit, index) => ({
        index,
        rank: unit.ranks[path],
        segKey: unit.sourceSegmentIds?.[0] ?? unit.id ?? String(index),
      }))
      .filter((entry): entry is { index: number; rank: number; segKey: string } => entry.rank != null)
      .sort((a, b) => a.rank - b.rank || a.index - b.index);
    const segDense = new Map<string, number>();
    let nextDense = 1;
    for (const entry of ranked) {
      let dense = segDense.get(entry.segKey);
      if (dense == null) {
        dense = nextDense;
        nextDense += 1;
        segDense.set(entry.segKey, dense);
      }
      out[entry.index]!.ranks[path] = dense;
    }
  }
  return out;
}

export type ReserveLeaderOptions = {
  /** Cap how many non-subject-authored units can claim channel-leader slots (remaining ones stay in fused order). */
  maxNonSubjectLeaders?: number;
};

/**
 * Rank fusion rewards a unit that is moderately placed on several paths over one that is first on a single path. On
 * transcripts the vector path often finds the right window at rank 1 to 6 while the lexical path misses it (the
 * question says "finally flew", the record says "launched"), and fusion then pushes it past the token budget.
 * Units that lead a path keep a place at the head of the list: vector rank <= `vector` or full-text rank <= `fts`.
 * The promoted units keep their fused order, then the rest follow in theirs. Nothing is added or removed.
 */
export function reserveChannelLeaders<T extends { ranks: PathRanks; authoredBySubject?: boolean }>(
  units: T[],
  leaders: { vector: number; fts: number } = CHANNEL_LEADERS,
  opts?: ReserveLeaderOptions,
): T[] {
  const lead: T[] = [];
  const rest: T[] = [];
  const maxNonSubject = opts?.maxNonSubjectLeaders ?? Number.POSITIVE_INFINITY;
  let nonSubjectLeads = 0;
  for (const unit of units) {
    const vector = unit.ranks.vector;
    const fts = unit.ranks.fts;
    const isLeader = (vector != null && vector <= leaders.vector) || (fts != null && fts <= leaders.fts);
    if (isLeader && (unit.authoredBySubject !== false || nonSubjectLeads < maxNonSubject)) {
      if (unit.authoredBySubject === false) nonSubjectLeads += 1;
      lead.push(unit);
    } else {
      rest.push(unit);
    }
  }
  return [...lead, ...rest];
}

/**
 * Effective per-asset diversity cap. When no explicit override is supplied and the authorised
 * corpus spans at most 12 distinct assets, lift the cap from 3 to 5 so a long oral history
 * split into a handful of slices does not starve relevant turns in the same section.
 */
export function effectiveDiversityCap(distinctAssets: number, requestedCap?: number): number {
  if (requestedCap != null) return requestedCap;
  if (distinctAssets > 0 && distinctAssets <= SMALL_CORPUS_ASSET_LIMIT) {
    return Math.max(DIVERSITY_CAP, SMALL_CORPUS_DIVERSITY_CAP);
  }
  return DIVERSITY_CAP;
}

/** Keep at most `cap` units per asset. Input order is rank order. Units over the cap are skipped. */
export function applyDiversity<T extends { assetId: string }>(
  units: T[],
  cap?: number,
  opts?: { distinctAssets?: number },
): T[] {
  const limit = effectiveDiversityCap(opts?.distinctAssets ?? 0, cap);
  const counts = new Map<string, number>();
  const kept: T[] = [];
  for (const unit of units) {
    const seen = counts.get(unit.assetId) ?? 0;
    if (seen >= limit) continue;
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
