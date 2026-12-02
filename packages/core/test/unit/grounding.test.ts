import { describe, expect, it } from "vitest";
import type { AnswerEnvelope } from "@posthumous/contracts";
import { validateEnvelope } from "../../src/index";

const A = "018f6b2e-7b6a-7000-8000-000000000001";
const B = "018f6b2e-7b6a-7000-8000-000000000002";
const C = "018f6b2e-7b6a-7000-8000-000000000003";
const D = "018f6b2e-7b6a-7000-8000-000000000004";
const OTHER = "018f6b2e-7b6a-7000-8000-000000000005";

const source = "Blue notebook on the shelf.";

function answer(text = "Blue notebook."): AnswerEnvelope {
  return {
    turnId: C,
    snapshotId: D,
    policyEpoch: 2,
    mode: "MEMORIAL_TEXT",
    disclosure: "AI_REPRESENTATION",
    outcome: "ANSWER",
    utterances: [
      {
        text,
        kind: "DIRECT",
        claimIds: [],
        evidence: [{ assetId: A, segmentId: B, version: 1, charStart: 0, charEnd: 13 }],
      },
    ],
  };
}

describe("grounding validator", () => {
  it("accepts a quote that matches the retrieved span", () => {
    const result = validateEnvelope(answer(source.slice(0, 13)), [{ segmentId: B, assetId: A, version: 1, text: source }]);
    expect(result.ok).toBe(true);
  });

  it("rejects evidence outside the retrieved set", () => {
    const result = validateEnvelope(answer(), [OTHER]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.violations.some((item) => item.code === "evidence_not_in_retrieved_set")).toBe(true);
  });

  it("rejects a quote that does not match the offsets", () => {
    const result = validateEnvelope(answer("A different sentence."), [{ segmentId: B, assetId: A, version: 1, text: source }]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.violations.some((item) => item.code === "quote_offset_mismatch")).toBe(true);
  });

  it("rejects offsets past the end of the source", () => {
    const envelope = answer("Blue");
    envelope.utterances[0]!.evidence[0]!.charEnd = 500;
    const result = validateEnvelope(envelope, [{ segmentId: B, assetId: A, text: source }]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.violations.some((item) => item.code === "quote_out_of_range")).toBe(true);
  });

  it("rejects a refusal that still carries evidence", () => {
    const envelope: AnswerEnvelope = {
      turnId: C,
      snapshotId: D,
      policyEpoch: 2,
      mode: "NEUTRAL",
      disclosure: "SYSTEM",
      outcome: "ABSTAIN",
      utterances: [
        { text: "I don't know.", kind: "UNKNOWN", claimIds: [], evidence: [{ assetId: A, segmentId: B, version: 1 }] },
      ],
    };
    const result = validateEnvelope(envelope, [B]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.violations.some((item) => item.code === "refusal_has_evidence")).toBe(true);
  });

  it("accepts a refusal with an empty retrieved set", () => {
    const envelope: AnswerEnvelope = {
      turnId: C,
      snapshotId: D,
      policyEpoch: 2,
      mode: "NEUTRAL",
      disclosure: "SYSTEM",
      outcome: "BLOCK",
      utterances: [{ text: "I can't do that.", kind: "SYSTEM", claimIds: [], evidence: [] }],
    };
    expect(validateEnvelope(envelope, []).ok).toBe(true);
  });

  it("rejects a generated answer that drops the mode label", () => {
    const envelope = answer(source.slice(0, 13));
    envelope.disclosure = "SYSTEM";
    const result = validateEnvelope(envelope, new Set([B]));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.violations.some((item) => item.code === "disclosure_mismatch")).toBe(true);
  });

  it("requires the playback clip to be in the retrieved set", () => {
    const envelope: AnswerEnvelope = {
      turnId: C,
      snapshotId: D,
      policyEpoch: 2,
      mode: "ARCHIVE",
      disclosure: "ORIGINAL_RECORDING",
      outcome: "ORIGINAL_PLAYBACK",
      utterances: [{ text: "Original recording.", kind: "SYSTEM", claimIds: [], evidence: [] }],
      originalClip: { assetId: A, segmentId: B, version: 1, startMs: 0, endMs: 1000 },
    };
    expect(validateEnvelope(envelope, []).ok).toBe(false);
    expect(validateEnvelope(envelope, [{ segmentId: B, assetId: A, version: 1 }]).ok).toBe(true);
  });
});

describe("quote slice with source whitespace", () => {
  it("accepts a hard-wrapped source slice shown with single spaces", () => {
    const wrapped = "I went to the school  and then\nI came home late.";
    const text = "I went to the school and then I came home late.";
    const envelope = answer(text);
    envelope.utterances[0]!.evidence[0]!.charEnd = wrapped.length;
    const result = validateEnvelope(envelope, [{ segmentId: B, assetId: A, version: 1, text: wrapped }]);
    expect(result.ok).toBe(true);
  });
});
