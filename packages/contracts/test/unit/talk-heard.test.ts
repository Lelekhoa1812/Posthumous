import { describe, expect, it } from "vitest";
import { TalkHeardSchema, TalkTurnRequestSchema } from "../../src/index";

const REQUEST = "018f6b2e-7b6a-7000-8000-000000000011";
const PREVIOUS = "018f6b2e-7b6a-7000-8000-000000000010";

const turn = { requestId: REQUEST, text: "And then what happened?", locale: "en" };

describe("talk heard report (barge-in)", () => {
  it("accepts a cut on the first line, with nothing heard in full", () => {
    expect(TalkHeardSchema.safeParse({ turnRequestId: PREVIOUS, lastFullLineIndex: null, cutLineIndex: 0 }).success).toBe(true);
  });

  it("accepts lines heard in full before a cut", () => {
    expect(TalkHeardSchema.safeParse({ turnRequestId: PREVIOUS, lastFullLineIndex: 1, cutLineIndex: 2 }).success).toBe(true);
  });

  it("accepts a report with no cut line", () => {
    expect(TalkHeardSchema.safeParse({ turnRequestId: PREVIOUS, lastFullLineIndex: 3, cutLineIndex: null }).success).toBe(true);
  });

  it("rejects a last full line that is not before the cut", () => {
    expect(TalkHeardSchema.safeParse({ turnRequestId: PREVIOUS, lastFullLineIndex: 2, cutLineIndex: 2 }).success).toBe(false);
    expect(TalkHeardSchema.safeParse({ turnRequestId: PREVIOUS, lastFullLineIndex: 3, cutLineIndex: 1 }).success).toBe(false);
  });

  it("rejects a turn request id that is not a uuid", () => {
    expect(TalkHeardSchema.safeParse({ turnRequestId: "previous", lastFullLineIndex: null, cutLineIndex: 0 }).success).toBe(false);
  });

  it("rejects line indexes outside the line bounds", () => {
    expect(TalkHeardSchema.safeParse({ turnRequestId: PREVIOUS, lastFullLineIndex: null, cutLineIndex: 12 }).success).toBe(false);
    expect(TalkHeardSchema.safeParse({ turnRequestId: PREVIOUS, lastFullLineIndex: -1, cutLineIndex: 2 }).success).toBe(false);
    expect(TalkHeardSchema.safeParse({ turnRequestId: PREVIOUS, lastFullLineIndex: 1.5, cutLineIndex: 2 }).success).toBe(false);
  });

  it("rejects unknown keys, since the request is strict", () => {
    expect(TalkHeardSchema.safeParse({ turnRequestId: PREVIOUS, lastFullLineIndex: null, cutLineIndex: 0, playedMs: 900 }).success).toBe(false);
  });

  it("requires both fields to be present, even when null", () => {
    expect(TalkHeardSchema.safeParse({ turnRequestId: PREVIOUS, cutLineIndex: 0 }).success).toBe(false);
  });
});

describe("talk turn request with heard", () => {
  it("still accepts a turn without a heard report", () => {
    expect(TalkTurnRequestSchema.safeParse(turn).success).toBe(true);
  });

  it("carries a valid heard report through the parse", () => {
    const parsed = TalkTurnRequestSchema.parse({ ...turn, heard: { turnRequestId: PREVIOUS, lastFullLineIndex: 0, cutLineIndex: 1 } });
    expect(parsed.heard).toEqual({ turnRequestId: PREVIOUS, lastFullLineIndex: 0, cutLineIndex: 1 });
  });

  it("rejects an invalid heard report on the turn", () => {
    expect(TalkTurnRequestSchema.safeParse({ ...turn, heard: { turnRequestId: PREVIOUS, lastFullLineIndex: 4, cutLineIndex: 4 } }).success).toBe(false);
  });
});
