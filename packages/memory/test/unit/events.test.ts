import { effectiveEventDecision } from "../../src/review";
import { describe, expect, it } from "vitest";
import { prepareEvents } from "../../src/events";
import { extractSpan } from "../../src/extract";
import { ExtractionOutputSchema } from "../../src/types";
import { checkEventDecisions } from "../../src/review";
import { MemoryError } from "../../src/errors";
import { namedRouterDouble } from "../helpers/named-router-double";

const SPAN = "I moved to Da Nang in 2004 with my brother.";

function claimJson(overrides: Record<string, unknown> = {}) {
  return {
    statement: "The subject moved to Da Nang in 2004.",
    predicate: "moved_to",
    object: { type: "literal", value: "Da Nang" },
    quote: "moved to Da Nang in 2004",
    speaker: "SUBJECT",
    polarity: "POSITIVE",
    modality: "ASSERTED",
    validFrom: "2004",
    validTo: null,
    timePrecision: "YEAR",
    sensitivity: "NORMAL",
    entities: [],
    ...overrides,
  };
}

const UNDATED = { validFromDate: null, validToDate: null, timePrecision: "UNKNOWN" as const };
const YEAR_2004 = { validFromDate: "2004-01-01", validToDate: "2004-12-31", timePrecision: "YEAR" as const };
const DAY_2004 = { validFromDate: "2004-03-05", validToDate: "2004-03-05", timePrecision: "DAY" as const };

describe("extraction output schema", () => {
  it("still accepts a reply without events", () => {
    const parsed = ExtractionOutputSchema.safeParse({ claims: [claimJson()] });
    expect(parsed.success).toBe(true);
  });

  it("accepts events that point at claims by index", () => {
    const parsed = ExtractionOutputSchema.safeParse({
      claims: [claimJson()],
      events: [{ title: "Move to Da Nang", eventType: "MOVE", claimIndexes: [0] }],
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects event fields the model should not invent", () => {
    const parsed = ExtractionOutputSchema.safeParse({
      claims: [claimJson()],
      events: [{ title: "Move", eventType: "MOVE", claimIndexes: [0], dateFrom: "2004-01-01" }],
    });
    expect(parsed.success).toBe(false);
  });
});

describe("prepareEvents", () => {
  it("takes dates only from the linked claims and uses the coarsest precision", () => {
    const { events, rejected } = prepareEvents(
      [{ title: "Move to Da Nang", eventType: "MOVE", claimIndexes: [0, 1] }],
      [YEAR_2004, DAY_2004],
    );
    expect(rejected).toBe(0);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ dateFrom: "2004-01-01", dateTo: "2004-12-31", datePrecision: "YEAR" });
    expect(events[0]?.claims).toEqual([YEAR_2004, DAY_2004]);
  });

  it("keeps an event with no dated claim undated and never invents a date", () => {
    const { events } = prepareEvents([{ title: "Something happened", eventType: "OTHER", claimIndexes: [0] }], [UNDATED]);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ dateFrom: null, dateTo: null, datePrecision: "UNKNOWN" });
  });

  it("drops indexes that point at rejected or missing claims, and rejects an event left with no claim", () => {
    const { events, rejected, reasons } = prepareEvents(
      [
        { title: "Partly linked", eventType: "MOVE", claimIndexes: [0, 1, 9] },
        { title: "Fully unlinked", eventType: "MOVE", claimIndexes: [1, 9] },
      ],
      [YEAR_2004, undefined],
    );
    expect(events).toHaveLength(1);
    expect(events[0]?.claims).toEqual([YEAR_2004]);
    expect(rejected).toBe(1);
    expect(reasons).toEqual(["event_unlinked"]);
  });

  it("rejects malformed event candidates without throwing", () => {
    const { events, rejected, reasons } = prepareEvents([{ title: "x", eventType: "MOVE", claimIndexes: [0] }, "not an event"], [YEAR_2004]);
    expect(events).toHaveLength(0);
    expect(rejected).toBe(2);
    expect(reasons).toEqual(["schema_invalid", "schema_invalid"]);
  });
});

describe("extractSpan with a named router double", () => {
  it("writes events from a reply that has claims and events, and drops the bad link", async () => {
    const router = namedRouterDouble({
      claims: [claimJson(), claimJson({ quote: "words that are not in the span", statement: "Something else." })],
      events: [
        { title: "Move to Da Nang", eventType: "MOVE", claimIndexes: [0, 1] },
        { title: "Ghost event", eventType: "MOVE", claimIndexes: [1] },
      ],
    });
    const out = await extractSpan(router, { text: SPAN, authorship: "SUBJECT", language: "en", origin: "TYPED", subjectName: "Test" });
    expect(out.claims.filter(Boolean)).toHaveLength(1);
    expect(out.events).toHaveLength(1);
    expect(out.events[0]).toMatchObject({ title: "Move to Da Nang", dateFrom: "2004-01-01", dateTo: "2004-12-31", datePrecision: "YEAR" });
    expect(out.events[0]?.claims[0]).toBe(out.claims.find(Boolean));
    expect(out.reasons).toEqual(["quote_absent", "event_unlinked"]);
  });

  it("accepts a reply without events and yields no events", async () => {
    const router = namedRouterDouble({ claims: [claimJson()] });
    const out = await extractSpan(router, { text: SPAN, authorship: "SUBJECT", language: "en", origin: "TYPED", subjectName: "Test" });
    expect(out.claims.filter(Boolean)).toHaveLength(1);
    expect(out.events).toEqual([]);
    expect(out.reasons).toEqual([]);
  });
});

describe("checkEventDecisions", () => {
  const A = "00000000-0000-7000-8000-000000000001";
  const B = "00000000-0000-7000-8000-000000000002";

  it("accepts one decision per pending event of the story", () => {
    expect(() => checkEventDecisions([A, B], [{ eventId: A, decision: "APPROVE" }, { eventId: B, decision: "RESTRICT" }], true)).not.toThrow();
  });

  it("requires a decision for every pending event", () => {
    expect(() => checkEventDecisions([A, B], [{ eventId: A, decision: "APPROVE" }], true)).toThrow(MemoryError);
  });

  it("rejects duplicates and events that are not pending on this story", () => {
    expect(() => checkEventDecisions([A], [{ eventId: A, decision: "APPROVE" }, { eventId: A, decision: "REJECT" }], true)).toThrow(
      "event_decision_duplicate",
    );
    expect(() => checkEventDecisions([A], [{ eventId: B, decision: "APPROVE" }], true)).toThrow("event_decision_invalid");
  });

  it("requires every event to be rejected when the story text is rejected", () => {
    expect(() => checkEventDecisions([A], [{ eventId: A, decision: "APPROVE" }], false)).toThrow("text_rejected");
    expect(() => checkEventDecisions([A], [{ eventId: A, decision: "REJECT" }], false)).not.toThrow();
  });
});

describe("an event follows the claims it cites", () => {
  it("is never kept when a linked claim is left out or kept private", () => {
    expect(effectiveEventDecision("APPROVE", ["APPROVE", "APPROVE"])).toBe("APPROVE");
    expect(effectiveEventDecision("APPROVE", ["APPROVE", "REJECT"])).toBe("REJECT");
    expect(effectiveEventDecision("APPROVE", ["REJECT", "RESTRICT"])).toBe("RESTRICT");
    expect(effectiveEventDecision("REJECT", ["APPROVE"])).toBe("REJECT");
    expect(effectiveEventDecision("RESTRICT", ["APPROVE"])).toBe("RESTRICT");
  });
});
