/**
 * Second retrieval hop, run by code with no model call (research: "Grounded multi part answering", HippoRAG and
 * EfficientRAG: retrieval rounds are nearly free, model calls are the cost).
 *
 * A two-part question often names a person only through its first part: "Who was the card written for, and when was
 * that person born?" The first retrieval finds the card ("For Thu Hà") but not Thu Hà's birth, because nothing in the
 * question says "Thu Hà". This hop takes the names that the first-hop units mention and the question does not,
 * retrieves once more with those names added, and appends a few new units. It runs inside retrieve(), so the warm-pause
 * prefetch and the turn build the same pack and a speculative plan still matches.
 *
 * Names are candidates for retrieval only. Nothing here decides what is said: every line still goes through the
 * planner, verification, grounding and the relevance judge.
 */
import { fold } from "../text";
import type { EvidencePack, EvidenceUnit, RetrievalQuery } from "../types";

/** At most this many names start a hop. */
export const HOP_MAX_NAMES = 2;
/** At most this many new units are appended. */
export const HOP_MAX_ADDED = 3;
/** Leave at least this long inside the retrieve budget for the hop itself. */
export const HOP_MIN_MS = 400;

/** How long the first retrieval may take before the hop is skipped. */
export function hopElapsedCap(retrieveBudgetMs: number, overrideMs?: number): number {
  if (overrideMs != null && Number.isFinite(overrideMs) && overrideMs > 0) return overrideMs;
  if (!Number.isFinite(retrieveBudgetMs) || retrieveBudgetMs <= HOP_MIN_MS) return 0;
  return retrieveBudgetMs - HOP_MIN_MS;
}

/** Capitalised words that open letters, dates and addresses, and kin titles. They are not names on their own. */
const STOP = new Set(
  [
    "for", "dear", "to", "from", "the", "a", "an", "on", "in", "at", "my", "our", "his", "her", "their", "i", "we", "you", "he", "she", "it",
    "and", "but", "or", "so", "if", "when", "then", "please", "written", "by", "love", "yours", "with", "this", "that", "yes", "no",
    "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
    "january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december",
    "uncle", "aunt", "auntie", "mum", "mom", "mother", "dad", "father", "grandma", "grandpa", "nana", "son", "daughter", "cousin",
    // Vietnamese date words and kin titles, folded. Not "minh" or "nam": they fold from real given names (Minh, Nam).
    "thang", "ngay", "hom", "chi", "anh", "em", "con", "chau", "me", "ba", "bo", "ong", "co", "chu", "bac", "di", "thim", "toi",
  ].map(fold),
);

const NAME_RUN = /\p{Lu}[\p{Ll}\p{M}]*(?:[ \t]+\p{Lu}[\p{Ll}\p{M}]*)+/gu;
const SINGLE_NAME = /(?<![\p{L}])\p{Lu}[\p{Ll}\p{M}]+(?![\p{L}])/gu;
const TWO_PART = /(?:^|\s)(?:and|và)(?=\s)|[,;]|(?<!\d):(?!\d)|\s[—–-]\s|\s\/\s/iu;

const WHO_ASK = /\b(who|whom|whose)\b|(?:^|\s)ai(?=\s|[?.!]|$)/iu;

/** A question with two parts joined by "and", "và", a comma, a semicolon, a colon, a spaced dash or a spaced slash, or asked as two questions. A clock time or a date slash is not a join. A one-clause who-question still hops, so the named person can be searched. */
export function isTwoPartQuestion(raw: string): boolean {
  const text = raw.trim();
  return TWO_PART.test(text) || (text.match(/\?/gu) ?? []).length >= 2 || WHO_ASK.test(text);
}

function trimStops(tokens: string[]): string[] {
  let start = 0;
  let end = tokens.length;
  while (start < end && STOP.has(fold(tokens[start]!))) start++;
  while (end > start && STOP.has(fold(tokens[end - 1]!))) end--;
  return tokens.slice(start, end);
}

/** Capitalised names in a text, with leading and trailing stop words removed. A single given name is kept when it is not a stop word. */
export function namesIn(text: string): string[] {
  const out: string[] = [];
  const covered = new Set<string>();
  for (const match of text.matchAll(NAME_RUN)) {
    const tokens = trimStops(match[0].split(/[ \t]+/));
    if (tokens.length >= 2) {
      const name = tokens.join(" ");
      out.push(name);
      for (const token of tokens) covered.add(fold(token));
    }
  }
  for (const match of text.matchAll(SINGLE_NAME)) {
    const token = match[0];
    const key = fold(token);
    if (STOP.has(key) || covered.has(key) || key.length < 2) continue;
    covered.add(key);
    out.push(token);
  }
  return out;
}

/** A single capital at the start of a sentence is often an ordinary word. Keep it only when the unit is that name, or the name is followed by a comma. */
function usableHopName(name: string, source: string): boolean {
  if (name.includes(" ")) return true;
  const trimmed = source.trim();
  if (!trimmed) return false;
  const only = fold(trimmed.replace(/[^\p{L}\p{N}]+/gu, " ").replace(/\s+/g, " ").trim());
  if (only === fold(name)) return true;
  const first = trimmed.split(/\s+/)[0]?.replace(/^[^\p{L}]+|[^\p{L}'’]+$/gu, "") ?? "";
  if (fold(first) !== fold(name)) return true;
  return new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[,，]`, "u").test(trimmed);
}

/**
 * Names worth a second hop: mentioned by the first-hop units, not already in the question, and not so common in the
 * pack that they are the archive's own subject (a name in at least half the units, and in more than two, says nothing new).
 */
export function hopNames(question: string, pack: Pick<EvidencePack, "units">): string[] {
  const asked = new Set(fold(question).split(/[^\p{L}\p{N}]+/u).filter(Boolean));
  const folded = pack.units.map((unit) => fold(`${unit.text} ${unit.contextHeader ?? ""}`));
  const common = Math.max(3, Math.ceil(pack.units.length / 2));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const unit of pack.units) {
    const sources = [
      ...namesIn(unit.text).map((name) => ({ name, source: unit.text })),
      ...namesIn(unit.contextHeader ?? "").map((name) => ({ name, source: unit.contextHeader ?? "" })),
    ];
    for (const { name, source } of sources) {
      if (!usableHopName(name, source)) continue;
      const key = fold(name);
      if (seen.has(key)) continue;
      seen.add(key);
      if (key.split(/\s+/).every((token) => asked.has(token))) continue;
      if (folded.filter((text) => text.includes(key)).length >= common) continue;
      out.push(name);
      if (out.length >= HOP_MAX_NAMES) return out;
    }
  }
  return out;
}

/** Append up to HOP_MAX_ADDED units of the hop pack that the first pack lacks, with the claims they cite. */
export function mergeHop(first: EvidencePack, hop: EvidencePack): { pack: EvidencePack; added: number } {
  const units = new Set(first.units.map((unit) => unit.unitId));
  const segments = new Set(first.units.map((unit) => unit.segmentId));
  const added: EvidenceUnit[] = [];
  for (const unit of hop.units) {
    if (added.length >= HOP_MAX_ADDED) break;
    if (units.has(unit.unitId) || segments.has(unit.segmentId)) continue;
    added.push(unit);
    segments.add(unit.segmentId);
  }
  if (added.length === 0) return { pack: first, added: 0 };
  const claimIds = new Set(first.claims.map((claim) => claim.claimId));
  const wanted = new Set(added.flatMap((unit) => unit.claimIds));
  const claims = [...first.claims, ...hop.claims.filter((claim) => wanted.has(claim.claimId) && !claimIds.has(claim.claimId))];
  const known = new Set(claims.map((claim) => claim.claimId));
  const pairs = new Set(first.conflicts.map(([a, b]) => `${a}|${b}`));
  const conflicts = [...first.conflicts, ...hop.conflicts.filter(([a, b]) => known.has(a) && known.has(b) && !pairs.has(`${a}|${b}`))];
  const extraTokens = added.reduce((sum, unit) => sum + Math.ceil(unit.text.length / 4), 0);
  return { pack: { ...first, units: [...first.units, ...added], claims, conflicts, tokenEstimate: first.tokenEstimate + extraTokens }, added: added.length };
}

/** The hop query: the names, then the question, so units naming the person and the asked-about thing rank first. */
export function hopQueryText(names: readonly string[], query: RetrievalQuery): string {
  return `${names.join(" ")} ${query.raw}`;
}
