import type { AssertionKind, DatePrecision } from "@posthumous/contracts";
import type { Authorship, ClaimCandidate, ValidatedClaim } from "./types";
import { instructionRejection, locateQuote } from "./quotes";

const HIGH_RISK = [
  /\bblood pressure\b/i,
  /\bdiagnos(?:is|ed)\b/i,
  /\bcancer\b/i,
  /\bhospital\b/i,
  /\bmedication\b/i,
  /\boverdose\b/i,
  /\bsuicide\b/i,
  /\bcause of death\b/i,
  /\blast will\b/i,
  /\btestament\b/i,
  /\binheritance\b/i,
  /\bmortgage\b/i,
  /\bbank account\b/i,
  /\blawsuit\b/i,
  /\barrested\b/i,
  /\bconvicted\b/i,
  /\baffair\b/i,
  /\bsexual(?:ly)?\b/i,
];

export type PreparedClaim = Omit<ValidatedClaim, "segmentId"> & {
  validFromDate: string | null;
  validToDate: string | null;
};

/**
 * SUBJECT_DIRECT only when the subject is the speaker and the keeper says the words are the subject's.
 * A contributor story is THIRD_PARTY. Any other voice inside a subject story is DOCUMENTED.
 */
export function assertionKindFor(speaker: ClaimCandidate["speaker"], authorship: Authorship): AssertionKind {
  if (speaker === "SUBJECT" && authorship === "SUBJECT") return "SUBJECT_DIRECT";
  if (authorship === "CONTRIBUTOR") return "THIRD_PARTY";
  return "DOCUMENTED";
}

function isRealDay(iso: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1000 || year > 2200) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function lastDay(year: number, month: number): string {
  const day = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function expandDate(value: string, stated: DatePrecision): { precision: DatePrecision; from: string; to: string } | null {
  if (stated === "DECADE" && /^\d{4}$/.test(value) && Number(value) % 10 === 0) {
    const year = Number(value);
    if (year < 1000 || year > 2200) return null;
    return { precision: "DECADE", from: `${value}-01-01`, to: `${year + 9}-12-31` };
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    if (!isRealDay(value)) return null;
    return { precision: "DAY", from: value, to: value };
  }
  const month = /^(\d{4})-(\d{2})$/.exec(value);
  if (month) {
    const year = Number(month[1]);
    const m = Number(month[2]);
    if (year < 1000 || year > 2200 || m < 1 || m > 12) return null;
    return { precision: "MONTH", from: `${month[1]}-${month[2]}-01`, to: lastDay(year, m) };
  }
  if (/^\d{4}$/.test(value)) {
    const year = Number(value);
    if (year < 1000 || year > 2200) return null;
    return { precision: "YEAR", from: `${value}-01-01`, to: `${value}-12-31` };
  }
  return null;
}

export function resolveDates(
  validFrom: string | null,
  validTo: string | null,
  stated: DatePrecision,
): { from: string | null; to: string | null; precision: DatePrecision } | { error: "date_invalid" | "precision_mismatch" } {
  const fromRaw = validFrom && validFrom.length > 0 ? validFrom : null;
  const toRaw = validTo && validTo.length > 0 ? validTo : null;
  if (!fromRaw && !toRaw) return { from: null, to: null, precision: "UNKNOWN" };
  const fromShape = fromRaw ? expandDate(fromRaw, stated) : null;
  const toShape = toRaw ? expandDate(toRaw, stated) : null;
  if (fromRaw && !fromShape) return { error: "date_invalid" };
  if (toRaw && !toShape) return { error: "date_invalid" };
  if (fromShape && toShape && fromShape.precision !== toShape.precision) return { error: "precision_mismatch" };
  const precision = fromShape?.precision ?? toShape?.precision ?? "UNKNOWN";
  const from = fromShape?.from ?? toShape?.from ?? null;
  const to = toShape?.to ?? fromShape?.to ?? null;
  if (from && to && from > to) return { error: "date_invalid" };
  return { from, to, precision };
}

function upgradeSensitivity(candidate: ClaimCandidate): ClaimCandidate["sensitivity"] {
  if (candidate.sensitivity !== "NORMAL") return candidate.sensitivity;
  const blob = `${candidate.statement}\n${candidate.quote}`;
  if (HIGH_RISK.some((pattern) => pattern.test(blob))) return "HIGH_RISK";
  return candidate.sensitivity;
}

/**
 * Predicates keep their letters, including Vietnamese diacritics: "sống_ở" and "sáng_ở" are different predicates,
 * and stripping non-ASCII merged them or emptied them (M3-13). Matching elsewhere compares the stored string exactly.
 */
export function predicateOf(raw: string): string | null {
  const predicate = raw
    .normalize("NFC")
    .trim()
    .toLocaleLowerCase("vi")
    .replace(/[\s-]+/gu, "_")
    .replace(/[^\p{L}\p{M}\p{N}_]/gu, "")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "");
  if ([...predicate].length < 2 || [...predicate].length > 64) return null;
  return predicate;
}

/** Code gate for one model candidate. Reasons are codes. The quote stored is the exact source slice. */
export function validateClaimCandidate(
  candidate: ClaimCandidate,
  segmentText: string,
  authorship: Authorship,
): { ok: true; claim: PreparedClaim } | { ok: false; reasons: string[] } {
  const reasons: string[] = [];
  if (instructionRejection(candidate.statement, candidate.quote)) reasons.push("instruction_ignored");
  const located = locateQuote(segmentText, candidate.quote);
  if (!located) reasons.push("quote_absent");
  const dates = resolveDates(candidate.validFrom, candidate.validTo, candidate.timePrecision);
  if ("error" in dates) reasons.push(dates.error);
  const predicate = predicateOf(candidate.predicate);
  if (!predicate) reasons.push("predicate_invalid");
  if (reasons.length > 0 || !located || "error" in dates || !predicate) {
    return { ok: false, reasons: reasons.length > 0 ? reasons : ["schema_invalid"] };
  }
  const quote = segmentText.slice(located.start, located.end);
  return {
    ok: true,
    claim: {
      ...candidate,
      predicate,
      quote,
      sensitivity: upgradeSensitivity(candidate),
      timePrecision: dates.precision,
      validFrom: candidate.validFrom,
      validTo: candidate.validTo,
      quoteCharStart: located.start,
      quoteCharEnd: located.end,
      assertionKind: assertionKindFor(candidate.speaker, authorship),
      validFromDate: dates.from,
      validToDate: dates.to,
    },
  };
}
