/**
 * Relative time is resolved from approved claims the viewer can read.
 * The caller passes the `withActor` transaction. RLS applies. There is no owner connection.
 */
import type { Tx } from "@posthumous/db";
import { fold } from "./text";

export type RelativeKind = "year_after" | "after" | "before" | "age";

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

export function relativeRequest(question: string): RelativeRequest | null {
  const text = fold(question);
  if (/(?:calendar\s+)?year after|nam sau khi/.test(text)) return { kind: "year_after" };
  const age = text.match(/when (?:she|he|they) (?:was|were) (\d{1,3})\b|khi [\p{L}\s]{0,24}(\d{1,3}) tuoi/u);
  if (age) return { kind: "age", age: Number(age[1] ?? age[2]) };
  if (/\bbefore\b|truoc khi/.test(text)) return { kind: "before" };
  if (/\bafter\b|sau khi/.test(text)) return { kind: "after" };
  return null;
}

export function anchorTerms(question: string): string[] {
  const folded = fold(question);
  const marker = folded.match(/(?:calendar\s+year after|year after|nam sau khi|sau khi|truoc khi|after|before)/);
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
  if (!request) return null;
  if (request.kind === "age") {
    const birth = claims.find((claim) => claim.polarity !== "NEGATIVE" && /born|sinh/.test(fold(claim.statement)));
    const iso = birth ? parseClaimDate(birth.statement, birth.validFrom) : null;
    if (!iso || request.age == null) return null;
    return { iso, kind: "age", age: request.age };
  }
  const terms = anchorTerms(question);
  if (terms.length === 0) return null;
  let best: { score: number; iso: string } | null = null;
  for (const claim of claims) {
    if (claim.polarity === "NEGATIVE") continue;
    const iso = parseClaimDate(claim.statement, claim.validFrom);
    if (!iso) continue;
    const folded = fold(claim.statement);
    let score = 0;
    for (const term of terms) if (folded.includes(term)) score += 1;
    if (score === 0) continue;
    if (claim.assertionKind === "SUBJECT_DIRECT") score += 0.5;
    if (!best || score > best.score) best = { score, iso };
  }
  if (!best) return null;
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
