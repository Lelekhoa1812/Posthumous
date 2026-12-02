/**
 * Relative time is resolved from approved claims the viewer can read.
 * The caller passes the `withActor` transaction. RLS applies. There is no owner connection.
 */
import type { Tx } from "@posthumous/db";
import { fold } from "./text";

/** `youth` is a relative question with no number. It names no window, so it never filters. */
export type RelativeKind = "year_after" | "after" | "before" | "age" | "youth";

export type RelativeRequest = { kind: RelativeKind; age?: number };

export type AnchorClaim = {
  statement: string;
  validFrom: string | null;
  assertionKind: string;
  polarity: string;
};

const STOP = new Set([
  "she", "her", "his", "the", "and", "for", "that", "this", "with", "from", "have", "what", "when",
  "where", "who", "did", "was", "were", "year", "after", "before", "calendar",
  "write", "wrote", "written", "nam", "sau", "khi", "truoc", "ngay", "den", "toi", "cua",
]);

const MONTHS: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
  july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
};

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function isoDay(value: Date | string): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return value.slice(0, 10);
}

function addDays(iso: string, days: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year!, (month ?? 1) - 1, (day ?? 1) + days)).toISOString().slice(0, 10);
}

function addYears(iso: string, years: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC((year ?? 0) + years, (month ?? 1) - 1, day ?? 1)).toISOString().slice(0, 10);
}

const VI_UNITS = new Map<string, number>([
  ["khong", 0], ["mot", 1], ["hai", 2], ["ba", 3], ["bon", 4], ["tu", 4], ["nam", 5], ["lam", 5],
  ["sau", 6], ["bay", 7], ["tam", 8], ["chin", 9],
]);

/** Vietnamese pronouns and kinship words that can lead an age phrase: "lúc ba hai mươi tuổi" is "my father, twenty". */
const VI_SUBJECTS = new Set([
  "toi", "minh", "con", "ba", "bo", "me", "ma", "ong", "ban", "anh", "chi", "em", "co", "chu", "bac", "cau", "chau", "no",
]);

/**
 * A Vietnamese numeral from 0 to 99 written in folded words: "hai muoi ba" is 23, "muoi lam" is 15.
 * Returns null unless the words are exactly one numeral. Digits pass through.
 */
export function viNumber(words: readonly string[]): number | null {
  if (words.length === 0) return null;
  if (words.length === 1 && /^\d{1,3}$/.test(words[0] ?? "")) return Number(words[0]);
  const first = words[0] ?? "";
  let total: number;
  let index: number;
  if (first === "muoi") {
    total = 10;
    index = 1;
  } else if (VI_UNITS.has(first) && words[1] === "muoi") {
    const tens = VI_UNITS.get(first) ?? 0;
    if (tens < 2) return null;
    total = tens * 10;
    index = 2;
  } else if (words.length === 1 && VI_UNITS.has(first)) {
    return VI_UNITS.get(first) ?? null;
  } else {
    return null;
  }
  if (index === words.length) return total;
  if (index === words.length - 1) {
    const unit = VI_UNITS.get(words[index] ?? "") ?? 0;
    if (unit > 0) return total + unit;
  }
  return null;
}

/** "khi tôi 20 tuổi", "lúc ba hai mươi tuổi": the number before "tuổi", with one leading subject word removed when needed. */
function viAge(text: string): number | null {
  const match = text.match(/\b(?:khi|luc)\s+([\p{L}\d ]{1,40}?)\s+tuoi\b/u);
  if (!match) return null;
  const words = (match[1] ?? "").trim().split(/\s+/);
  const whole = viNumber(words);
  if (whole != null) return whole;
  if (words.length > 1 && VI_SUBJECTS.has(words[0] ?? "")) return viNumber(words.slice(1));
  return null;
}

export function relativeRequest(question: string): RelativeRequest | null {
  const text = fold(question);
  if (/(?:calendar\s+)?year after|nam sau khi/.test(text)) return { kind: "year_after" };
  const age = text.match(/\bwhen (?:i|you|she|he|they|we) (?:was|were) (\d{1,3})\b/);
  if (age) return { kind: "age", age: Number(age[1]) };
  const vi = viAge(text);
  if (vi != null && vi >= 0 && vi < 120) return { kind: "age", age: vi };
  if (/\bwhen (?:i|you|she|he|they|we) (?:was|were) (?:young|little|small|a child|a kid)\b/.test(text)) return { kind: "youth" };
  if (/\bhoi\s+(?:[\p{L}]+\s+){0,2}tre\b/u.test(text)) return { kind: "youth" };
  if (/\bbefore\b|truoc khi/.test(text)) return { kind: "before" };
  if (/\bafter\b|sau khi|sau (?:chien|cuoc)/.test(text)) return { kind: "after" };
  return null;
}

export function anchorTerms(question: string): string[] {
  const folded = fold(question);
  const marker = folded.match(/(?:calendar\s+year after|year after|nam sau khi|sau khi|truoc khi|after|before|sau(?=\s+(?:chien|cuoc)))/);
  const tail = marker ? folded.slice((marker.index ?? 0) + marker[0].length) : folded;
  const out: string[] = [];
  for (const word of tail.split(/[^\p{L}\p{N}]+/u)) {
    if (word.length < 3 || STOP.has(word) || /^\d+$/.test(word)) continue;
    if (!out.includes(word)) out.push(word);
    if (out.length >= 8) break;
  }
  return out;
}

export function parseClaimDate(statement: string, validFrom: string | null): string | null {
  const iso = statement.match(/\b((?:19|20)\d{2})-(\d{2})-(\d{2})\b/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const folded = fold(statement);
  const vi = folded.match(/\bngay\s+(\d{1,2})\s+thang\s+(\d{1,2})\s+nam\s+((?:19|20)\d{2})\b/);
  if (vi) {
    const day = Number(vi[1]);
    const month = Number(vi[2]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) return `${vi[3]}-${pad(month)}-${pad(day)}`;
  }
  for (const [name, month] of Object.entries(MONTHS)) {
    const dayFirst = folded.match(new RegExp(`\\b(\\d{1,2})\\s+${name}\\s+((?:19|20)\\d{2})\\b`));
    if (dayFirst) return `${dayFirst[2]}-${pad(month)}-${pad(Number(dayFirst[1]))}`;
    const monthFirst = folded.match(new RegExp(`\\b${name}\\s+(\\d{1,2}),?\\s+((?:19|20)\\d{2})\\b`));
    if (monthFirst) return `${monthFirst[2]}-${pad(month)}-${pad(Number(monthFirst[1]))}`;
  }
  if (validFrom && /^\d{4}-\d{2}-\d{2}/.test(validFrom)) return validFrom.slice(0, 10);
  return null;
}

export function pickAnchor(question: string, claims: readonly AnchorClaim[]): { iso: string; kind: RelativeKind; age?: number } | null {
  const request = relativeRequest(question);
  if (!request || request.kind === "youth") return null;
  if (request.kind === "age") {
    const birth = claims.find((claim) => claim.polarity !== "NEGATIVE" && /born|sinh/.test(fold(claim.statement)));
    const iso = birth ? parseClaimDate(birth.statement, birth.validFrom) : null;
    if (!iso || request.age == null) return null;
    return { iso, kind: "age", age: request.age };
  }
  const terms = anchorTerms(question);
  if (terms.length === 0) return null;
  let best: { score: number; iso: string; isos: Set<string> } | null = null;
  for (const claim of claims) {
    if (claim.polarity === "NEGATIVE") continue;
    const iso = parseClaimDate(claim.statement, claim.validFrom);
    if (!iso) continue;
    const folded = fold(claim.statement);
    let score = 0;
    for (const term of terms) if (folded.includes(term)) score += 1;
    if (score === 0) continue;
    if (claim.assertionKind === "SUBJECT_DIRECT") score += 0.5;
    if (!best || score > best.score) best = { score, iso, isos: new Set([iso]) };
    else if (score === best.score) best.isos.add(iso);
  }
  // Two equally good anchors on different dates are ambiguous. An ambiguous anchor sets no window.
  if (!best || best.isos.size !== 1) return null;
  return { iso: best.iso, kind: request.kind };
}

/** Both ends are set. A missing anchor returns null and the caller keeps the literal bounds. */
export function windowForAnchor(anchorIso: string, kind: RelativeKind, age?: number): { from: string; to: string } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(anchorIso)) return null;
  const year = Number(anchorIso.slice(0, 4));
  if (kind === "year_after") return { from: `${year + 1}-01-01`, to: `${year + 1}-12-31` };
  if (kind === "after") return { from: addDays(anchorIso, 1), to: `${year + 1}-12-31` };
  if (kind === "before") return { from: `${year - 1}-01-01`, to: addDays(anchorIso, -1) };
  if (kind === "age" && age != null && age >= 0 && age < 120) {
    const start = addYears(anchorIso, age);
    return { from: start, to: addDays(addYears(anchorIso, age + 1), -1) };
  }
  return null;
}

export function unitOverlaps(unit: { timeFrom: string | null; timeTo: string | null }, window: { from: string; to: string }): boolean {
  const from = (unit.timeFrom ?? unit.timeTo)?.slice(0, 10) ?? null;
  const to = (unit.timeTo ?? unit.timeFrom)?.slice(0, 10) ?? null;
  if (!from || !to) return false;
  return from <= window.to && to >= window.from;
}

/**
 * Soft temporal boost. Units in the window move first, each group keeping its rank order. Nothing is dropped.
 * When no unit is in the window, the order is returned unchanged.
 */
export function boostWindowUnits<T extends { timeFrom: string | null; timeTo: string | null }>(units: T[], window: { from: string; to: string }): T[] {
  const inside = units.filter((unit) => unitOverlaps(unit, window));
  if (inside.length === 0) return units;
  return [...inside, ...units.filter((unit) => !unitOverlaps(unit, window))];
}

export async function resolveAnchorDate(tx: Tx, subjectId: string, question: string): Promise<{ from: string; to: string } | null> {
  if (!relativeRequest(question)) return null;
  const rows = await tx
    .selectFrom("claims")
    .select(["statement", "valid_from", "assertion_kind", "polarity"])
    .where("subject_id", "=", subjectId)
    .where("review_state", "=", "APPROVED")
    .execute();
  const picked = pickAnchor(
    question,
    rows.map((row) => ({
      statement: row.statement,
      validFrom: row.valid_from ? isoDay(row.valid_from) : null,
      assertionKind: row.assertion_kind,
      polarity: row.polarity,
    })),
  );
  if (!picked) return null;
  return windowForAnchor(picked.iso, picked.kind, picked.age);
}
