import { describe, expect, it } from "vitest";
import { REALTIME_EVENT_TYPES, RealtimeEventSchema } from "../../src/index.js";

const A = "018f6b2e-7b6a-7000-8000-000000000001";
const B = "018f6b2e-7b6a-7000-8000-000000000002";
const C = "018f6b2e-7b6a-7000-8000-000000000003";

const base = {
  v: 1,
  sessionId: A,
  generationId: 7,
  seq: 18,
  policyEpoch: 12,
  timestamp: "2026-11-30T00:00:00Z",
};

describe("realtime events", () => {
  it("accepts a grounded verified utterance", () => {
    expect(
      RealtimeEventSchema.safeParse({
        ...base,
        type: "verified_utterance",
        turnId: B,
        payload: { text: "She kept the notebook.", citationIds: [C], kind: "DIRECT" },
      }).success,
    ).toBe(true);
  });

  it("accepts session start", () => {
    expect(
      RealtimeEventSchema.safeParse({
        ...base,
        type: "session.start",
        payload: { requestedMode: "ARCHIVE" },
      }).success,
    ).toBe(true);
  });

  it("lists every §9 event type", () => {
    expect(REALTIME_EVENT_TYPES).toHaveLength(20);
  });

  it("rejects a missing seq", () => {
    const { seq: _seq, ...rest } = base;
    expect(RealtimeEventSchema.safeParse({ ...rest, type: "session.close", payload: {} }).success).toBe(false);
  });

  it("rejects a missing generation id", () => {
    const { generationId: _generationId, ...rest } = base;
    expect(RealtimeEventSchema.safeParse({ ...rest, type: "error", payload: { code: "closed" } }).success).toBe(false);
  });

  it("rejects a missing policy epoch", () => {
    const { policyEpoch: _epoch, ...rest } = base;
    expect(RealtimeEventSchema.safeParse({ ...rest, type: "quota.exhausted", payload: { resource: "text" } }).success).toBe(false);
  });

  it("rejects a grounded utterance with no citation", () => {
    expect(
      RealtimeEventSchema.safeParse({
        ...base,
        type: "verified_utterance",
        turnId: B,
        payload: { text: "She kept the notebook.", citationIds: [], kind: "DIRECT" },
      }).success,
    ).toBe(false);
  });

  it("rejects a system utterance that cites evidence", () => {
    expect(
      RealtimeEventSchema.safeParse({
        ...base,
        type: "verified_utterance",
        turnId: B,
        payload: { text: "I can't do that.", citationIds: [C], kind: "SYSTEM" },
      }).success,
    ).toBe(false);
  });

  it("rejects an unknown event type", () => {
    expect(RealtimeEventSchema.safeParse({ ...base, type: "draft.token", payload: { text: "hi" } }).success).toBe(false);
  });
});
