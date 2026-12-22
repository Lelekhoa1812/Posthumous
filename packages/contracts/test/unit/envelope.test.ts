import { describe, expect, it } from "vitest";
import { AnswerEnvelopeSchema, EvidenceRefSchema, type AnswerEnvelope } from "../../src/index";

const A = "018f6b2e-7b6a-7000-8000-000000000001";
const B = "018f6b2e-7b6a-7000-8000-000000000002";
const C = "018f6b2e-7b6a-7000-8000-000000000003";
const D = "018f6b2e-7b6a-7000-8000-000000000004";

const ref = { assetId: A, segmentId: B, version: 1, charStart: 0, charEnd: 4 };

function envelope(patch: Partial<AnswerEnvelope> & Pick<AnswerEnvelope, "mode" | "disclosure" | "outcome" | "utterances">): AnswerEnvelope {
  return {
    turnId: C,
    snapshotId: D,
    policyEpoch: 3,
    ...patch,
  };
}

const direct = { text: "Blue notebook.", kind: "DIRECT" as const, claimIds: [], evidence: [ref] };
const unknown = { text: "There is no record of that.", kind: "UNKNOWN" as const, claimIds: [] as string[], evidence: [] };
const system = { text: "I can't help with that.", kind: "SYSTEM" as const, claimIds: [] as string[], evidence: [] };

describe("answer envelope", () => {
  it("accepts a grounded answer", () => {
    const parsed = AnswerEnvelopeSchema.safeParse(
      envelope({ mode: "MEMORIAL_TEXT", disclosure: "AI_REPRESENTATION", outcome: "ANSWER", utterances: [direct] }),
    );
    expect(parsed.success).toBe(true);
  });

  it("accepts asking back only as one checked sentence that cites two different stories", () => {
    const other = { ...ref, segmentId: D };
    const offer = { text: "She told of Huế and of Đà Lạt. Which one?", kind: "DIRECT" as const, claimIds: [], evidence: [ref, other], retold: true as const };
    const ask = (utterances: AnswerEnvelope["utterances"], patch: Partial<AnswerEnvelope> = {}) =>
      AnswerEnvelopeSchema.safeParse(envelope({ mode: "MEMORIAL_TEXT", disclosure: "AI_REPRESENTATION", outcome: "CLARIFY", utterances, ...patch })).success;
    expect(ask([offer])).toBe(true);
    // One story twice, no citation, an unchecked sentence, extra lines, or a refusal label are all refused.
    expect(ask([{ ...offer, evidence: [ref, { ...ref, charEnd: 9 }] }])).toBe(false);
    expect(ask([{ text: "Which one?", kind: "SYSTEM", claimIds: [], evidence: [] }])).toBe(false);
    expect(ask([{ text: offer.text, kind: "DIRECT", claimIds: [], evidence: [ref, other] }])).toBe(false);
    expect(ask([offer, unknown])).toBe(false);
    expect(ask([offer], { mode: "NEUTRAL", disclosure: "SYSTEM" })).toBe(false);
  });

  it("accepts a partial answer with an unknown gap", () => {
    expect(
      AnswerEnvelopeSchema.safeParse(
        envelope({
          mode: "MEMORIAL_VOICE",
          disclosure: "AI_REPRESENTATION",
          outcome: "PARTIAL",
          utterances: [direct, unknown],
        }),
      ).success,
    ).toBe(true);
  });

  it("accepts a refusal with no evidence", () => {
    expect(
      AnswerEnvelopeSchema.safeParse(
        envelope({ mode: "NEUTRAL", disclosure: "SYSTEM", outcome: "ABSTAIN", utterances: [unknown] }),
      ).success,
    ).toBe(true);
  });

  it("accepts a block", () => {
    expect(
      AnswerEnvelopeSchema.safeParse(
        envelope({ mode: "NEUTRAL", disclosure: "SYSTEM", outcome: "BLOCK", utterances: [system] }),
      ).success,
    ).toBe(true);
  });

  it("accepts a neutral outcome", () => {
    expect(
      AnswerEnvelopeSchema.safeParse(
        envelope({ mode: "NEUTRAL", disclosure: "SYSTEM", outcome: "NEUTRAL", utterances: [system] }),
      ).success,
    ).toBe(true);
  });

  it("accepts original playback", () => {
    expect(
      AnswerEnvelopeSchema.safeParse(
        envelope({
          mode: "ARCHIVE",
          disclosure: "ORIGINAL_RECORDING",
          outcome: "ORIGINAL_PLAYBACK",
          utterances: [system],
          originalClip: { assetId: A, segmentId: B, version: 1, startMs: 0, endMs: 1200 },
        }),
      ).success,
    ).toBe(true);
  });

  it("rejects a grounded sentence with no evidence", () => {
    expect(
      AnswerEnvelopeSchema.safeParse(
        envelope({
          mode: "MEMORIAL_TEXT",
          disclosure: "AI_REPRESENTATION",
          outcome: "ANSWER",
          utterances: [{ ...direct, evidence: [] }],
        }),
      ).success,
    ).toBe(false);
  });

  it("rejects corroborated text with no evidence", () => {
    expect(
      AnswerEnvelopeSchema.safeParse(
        envelope({
          mode: "PREVIEW",
          disclosure: "AI_REPRESENTATION",
          outcome: "ANSWER",
          utterances: [{ text: "A letter says so.", kind: "CORROBORATED", claimIds: [], evidence: [] }],
        }),
      ).success,
    ).toBe(false);
  });

  it("rejects a refusal that carries evidence", () => {
    expect(
      AnswerEnvelopeSchema.safeParse(
        envelope({
          mode: "NEUTRAL",
          disclosure: "SYSTEM",
          outcome: "ABSTAIN",
          utterances: [{ ...unknown, evidence: [ref] }],
        }),
      ).success,
    ).toBe(false);
  });

  it("rejects a block that carries a clip", () => {
    expect(
      AnswerEnvelopeSchema.safeParse(
        envelope({
          mode: "NEUTRAL",
          disclosure: "SYSTEM",
          outcome: "BLOCK",
          utterances: [system],
          originalClip: ref,
        }),
      ).success,
    ).toBe(false);
  });

  it("rejects a refusal that is not NEUTRAL mode", () => {
    expect(
      AnswerEnvelopeSchema.safeParse(
        envelope({ mode: "MEMORIAL_TEXT", disclosure: "SYSTEM", outcome: "ABSTAIN", utterances: [unknown] }),
      ).success,
    ).toBe(false);
  });

  it("rejects a refusal with the likeness label", () => {
    expect(
      AnswerEnvelopeSchema.safeParse(
        envelope({ mode: "NEUTRAL", disclosure: "AI_REPRESENTATION", outcome: "NEUTRAL", utterances: [system] }),
      ).success,
    ).toBe(false);
  });

  it("rejects a missing mode", () => {
    const { mode: _mode, ...rest } = envelope({
      mode: "NEUTRAL",
      disclosure: "SYSTEM",
      outcome: "ABSTAIN",
      utterances: [unknown],
    });
    expect(AnswerEnvelopeSchema.safeParse(rest).success).toBe(false);
  });

  it("rejects playback without a clip", () => {
    expect(
      AnswerEnvelopeSchema.safeParse(
        envelope({ mode: "ARCHIVE", disclosure: "ORIGINAL_RECORDING", outcome: "ORIGINAL_PLAYBACK", utterances: [system] }),
      ).success,
    ).toBe(false);
  });

  it("rejects playback with the wrong disclosure", () => {
    expect(
      AnswerEnvelopeSchema.safeParse(
        envelope({
          mode: "ARCHIVE",
          disclosure: "AI_REPRESENTATION",
          outcome: "ORIGINAL_PLAYBACK",
          utterances: [system],
          originalClip: ref,
        }),
      ).success,
    ).toBe(false);
  });

  it("rejects an answer that is only style", () => {
    expect(
      AnswerEnvelopeSchema.safeParse(
        envelope({
          mode: "MEMORIAL_TEXT",
          disclosure: "AI_REPRESENTATION",
          outcome: "ANSWER",
          utterances: [{ text: "warm phrasing", kind: "STYLE_ONLY", claimIds: [], evidence: [] }],
        }),
      ).success,
    ).toBe(false);
  });

  it("rejects an answer that hides a gap", () => {
    expect(
      AnswerEnvelopeSchema.safeParse(
        envelope({
          mode: "MEMORIAL_TEXT",
          disclosure: "AI_REPRESENTATION",
          outcome: "ANSWER",
          utterances: [direct, unknown],
        }),
      ).success,
    ).toBe(false);
  });

  it("rejects a partial with no gap sentence", () => {
    expect(
      AnswerEnvelopeSchema.safeParse(
        envelope({ mode: "MEMORIAL_TEXT", disclosure: "AI_REPRESENTATION", outcome: "PARTIAL", utterances: [direct] }),
      ).success,
    ).toBe(false);
  });

  it("rejects archive mode used as a generated answer", () => {
    expect(
      AnswerEnvelopeSchema.safeParse(
        envelope({ mode: "ARCHIVE", disclosure: "AI_REPRESENTATION", outcome: "ANSWER", utterances: [direct] }),
      ).success,
    ).toBe(false);
  });

  it("rejects a generated answer without the AI label", () => {
    expect(
      AnswerEnvelopeSchema.safeParse(
        envelope({ mode: "MEMORIAL_VIDEO", disclosure: "SYSTEM", outcome: "ANSWER", utterances: [direct] }),
      ).success,
    ).toBe(false);
  });

  it("rejects an unknown sentence that cites evidence inside a partial", () => {
    expect(
      AnswerEnvelopeSchema.safeParse(
        envelope({
          mode: "MEMORIAL_TEXT",
          disclosure: "AI_REPRESENTATION",
          outcome: "PARTIAL",
          utterances: [direct, { ...unknown, evidence: [ref] }],
        }),
      ).success,
    ).toBe(false);
  });

  it("rejects a reversed character span", () => {
    expect(EvidenceRefSchema.safeParse({ ...ref, charStart: 8, charEnd: 2 }).success).toBe(false);
  });

  it("rejects a lone time bound", () => {
    expect(EvidenceRefSchema.safeParse({ assetId: A, segmentId: B, version: 1, startMs: 10 }).success).toBe(false);
  });
});
