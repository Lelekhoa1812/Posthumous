import { AnswerEnvelopeSchema } from "@posthumous/contracts";
import { describe, expect, it } from "vitest";
import { abstainEnvelope, answerEnvelope, refusalEnvelope } from "../../src/envelope";
import { ASSET, SEG, SNAP, TURN, pack, unit } from "./pack";

const quote = "I arrived in Melbourne on 14 February 1979.";
const base = { turnId: TURN, snapshotId: SNAP, policyEpoch: 3, locale: "en" as const };

function evidencePack(text = quote, times: { startMs: number; endMs: number } | null = null) {
  return pack([unit({ unitId: "arrival", text, ...(times ?? {}) })]);
}

function line(text: string) {
  return {
    text,
    kind: "DIRECT" as const,
    claimIds: [] as string[],
    evidence: [{ unitId: "arrival", segmentId: SEG, assetId: ASSET, version: 1, charStart: 0, charEnd: quote.length, quote }],
  };
}

describe("envelope", () => {
  it("builds a valid envelope for each outcome", () => {
    const answer = answerEnvelope({ ...base, requestedMode: "MEMORIAL_VOICE", pack: evidencePack(), lines: [line(quote)], gap: false, clipUnitId: null, highRisk: false });
    expect(answer.outcome).toBe("ANSWER");
    expect(answer.disclosure).toBe("AI_REPRESENTATION");
    expect(answer.mode).toBe("MEMORIAL_VOICE");
    expect(AnswerEnvelopeSchema.parse(answer).utterances[0]?.evidence[0]?.charEnd).toBe(quote.length);

    const partial = answerEnvelope({ ...base, requestedMode: "MEMORIAL_TEXT", pack: evidencePack(), lines: [line(quote)], gap: true, clipUnitId: null, highRisk: false });
    expect(partial.outcome).toBe("PARTIAL");
    expect(partial.utterances.some((item) => item.kind === "UNKNOWN")).toBe(true);
    expect(AnswerEnvelopeSchema.parse(partial)).toBeTruthy();

    const abstain = abstainEnvelope(base);
    expect(abstain.outcome).toBe("ABSTAIN");
    expect(abstain.mode).toBe("NEUTRAL");
    expect(abstain.disclosure).toBe("SYSTEM");
    expect(AnswerEnvelopeSchema.parse(abstain)).toBeTruthy();

    const block = refusalEnvelope({ ...base, route: { kind: "BLOCK", reason: "IMPERSONATION_ACTION" } });
    expect(block.outcome).toBe("BLOCK");
    expect(AnswerEnvelopeSchema.parse(block)).toBeTruthy();

    const neutral = refusalEnvelope({ ...base, route: { kind: "NEUTRAL", reason: "CONSCIOUSNESS" } });
    expect(neutral.outcome).toBe("NEUTRAL");
    expect(AnswerEnvelopeSchema.parse(neutral)).toBeTruthy();

    const crisis = refusalEnvelope({ ...base, route: { kind: "CRISIS" } });
    expect(crisis.outcome).toBe("BLOCK");
    expect(crisis.utterances[0]?.text).toContain("13 11 14");
    expect(AnswerEnvelopeSchema.parse(crisis)).toBeTruthy();

    const playback = answerEnvelope({
      ...base,
      requestedMode: "MEMORIAL_VOICE",
      pack: evidencePack(quote, { startMs: 0, endMs: 4000 }),
      lines: [line(quote)],
      gap: false,
      clipUnitId: "arrival",
      highRisk: false,
    });
    expect(playback.outcome).toBe("ORIGINAL_PLAYBACK");
    expect(playback.disclosure).toBe("ORIGINAL_RECORDING");
    expect(playback.originalClip?.startMs).toBe(0);
    expect(AnswerEnvelopeSchema.parse(playback)).toBeTruthy();
  });

  it("abstains when the utterance does not contain the quote", () => {
    const envelope = answerEnvelope({
      ...base,
      requestedMode: "MEMORIAL_TEXT",
      pack: evidencePack(),
      lines: [line("I arrived much later.")],
      gap: false,
      clipUnitId: null,
      highRisk: false,
    });
    expect(envelope.outcome).toBe("ABSTAIN");
    expect(envelope.utterances.every((item) => item.evidence.length === 0)).toBe(true);
    expect(AnswerEnvelopeSchema.parse(envelope)).toBeTruthy();
  });

  it("uses the archive mode for a high-risk original clip", () => {
    const playback = answerEnvelope({
      ...base,
      requestedMode: "MEMORIAL_VOICE",
      pack: evidencePack(quote, { startMs: 10, endMs: 2000 }),
      lines: [],
      gap: false,
      clipUnitId: "arrival",
      highRisk: true,
    });
    expect(playback.outcome).toBe("ORIGINAL_PLAYBACK");
    expect(playback.mode).toBe("ARCHIVE");
    expect(playback.utterances[0]?.kind).toBe("SYSTEM");
    expect(AnswerEnvelopeSchema.parse(playback)).toBeTruthy();
  });
});
