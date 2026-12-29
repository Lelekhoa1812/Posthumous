import type { DatePrecision } from "@posthumous/contracts";
import { EventCandidateSchema } from "./types";

/** The part of a validated claim an event needs. Dates are the ones `resolveDates` already checked. */
export type DatedClaim = {
  validFromDate: string | null;
  validToDate: string | null;
  timePrecision: DatePrecision;
};

/** An event built in code. Its dates come only from its linked claims; nothing is defaulted or guessed. */
export type PreparedEvent<T extends DatedClaim = DatedClaim> = {
  title: string;
  eventType: string;
  claims: T[];
  dateFrom: string | null;
  dateTo: string | null;
  datePrecision: DatePrecision;
};

const RANK: Record<DatePrecision, number> = { UNKNOWN: 0, DAY: 1, MONTH: 2, YEAR: 3, DECADE: 4 };

/** Earliest known start, latest known end, and the coarsest precision among dated claims. */
function datesFrom(claims: readonly DatedClaim[]): Pick<PreparedEvent, "dateFrom" | "dateTo" | "datePrecision"> {
  const dated = claims.filter((claim) => claim.validFromDate !== null || claim.validToDate !== null);
  if (dated.length === 0) return { dateFrom: null, dateTo: null, datePrecision: "UNKNOWN" };
  const froms = dated.map((claim) => claim.validFromDate).filter((value): value is string => value !== null);
  const tos = dated.map((claim) => claim.validToDate).filter((value): value is string => value !== null);
  const coarsest = dated.reduce<DatePrecision>((acc, claim) => (RANK[claim.timePrecision] > RANK[acc] ? claim.timePrecision : acc), "UNKNOWN");
  return {
    dateFrom: froms.length > 0 ? froms.reduce((a, b) => (b < a ? b : a)) : null,
    dateTo: tos.length > 0 ? tos.reduce((a, b) => (b > a ? b : a)) : null,
    datePrecision: coarsest,
  };
}

/**
 * Turns the model's event proposals into events. `claimsByIndex` is aligned with the reply's `claims` array:
 * `undefined` marks a claim that failed validation. An event keeps only the indexes that point at a valid claim;
 * an event left with none is rejected with `event_unlinked`. Malformed proposals are rejected with `schema_invalid`.
 */
export function prepareEvents<T extends DatedClaim>(
  proposals: readonly unknown[],
  claimsByIndex: readonly (T | undefined)[],
): { events: PreparedEvent<T>[]; rejected: number; reasons: string[] } {
  const events: PreparedEvent<T>[] = [];
  const reasons: string[] = [];
  for (const proposal of proposals) {
    const parsed = EventCandidateSchema.safeParse(proposal);
    if (!parsed.success) {
      reasons.push("schema_invalid");
      continue;
    }
    const claims: T[] = [];
    for (const index of new Set(parsed.data.claimIndexes)) {
      const claim = claimsByIndex[index];
      if (claim) claims.push(claim);
    }
    if (claims.length === 0) {
      reasons.push("event_unlinked");
      continue;
    }
    events.push({
      title: parsed.data.title,
      eventType: parsed.data.eventType,
      claims,
      ...datesFrom(claims),
    });
  }
  return { events, rejected: reasons.length, reasons };
}
