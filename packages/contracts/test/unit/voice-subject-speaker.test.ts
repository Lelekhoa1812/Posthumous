import { describe, expect, it } from "vitest";
import { SetSubjectSpeakerRequestSchema, VoiceSampleSchema } from "../../src/voice";

const SAMPLE = {
  id: "11111111-1111-4111-8111-111111111111",
  status: "ACCEPTED",
  verdict: "accept",
  reasons: [],
  metrics: null,
  source: "RECORDED",
  durationMs: 12000,
  transcriptLanguage: "en",
  createdAt: "2026-12-01T00:00:00.000Z",
  bandLimited: false,
  speakers: [
    { label: "SPEAKER_00", speechMs: 9000, firstStartMs: 0 },
    { label: "SPEAKER_01", speechMs: 2000, firstStartMs: 4000 },
  ],
  subjectSpeaker: null,
  needsSubjectChoice: true,
};

describe("voice sample speakers (subject speaker choice)", () => {
  it("accepts per-speaker speech and the chosen subject speaker", () => {
    expect(VoiceSampleSchema.parse(SAMPLE).speakers).toHaveLength(2);
    expect(VoiceSampleSchema.parse({ ...SAMPLE, subjectSpeaker: "SPEAKER_01" }).subjectSpeaker).toBe("SPEAKER_01");
  });

  it("requires both fields, so a DTO cannot omit the choice", () => {
    const { subjectSpeaker: _omit, ...withoutChoice } = SAMPLE;
    expect(() => VoiceSampleSchema.parse(withoutChoice)).toThrow();
    const { speakers: _none, ...withoutSpeakers } = SAMPLE;
    expect(() => VoiceSampleSchema.parse(withoutSpeakers)).toThrow();
  });

  it("rejects negative or fractional speech timings", () => {
    const negative = [{ label: "SPEAKER_00", speechMs: -1, firstStartMs: 0 }];
    expect(() => VoiceSampleSchema.parse({ ...SAMPLE, speakers: negative })).toThrow();
    expect(() => VoiceSampleSchema.parse({ ...SAMPLE, speakers: [{ label: "A", speechMs: 1.5, firstStartMs: 0 }] })).toThrow();
  });

  it("rejects unknown keys on a speaker row", () => {
    const extra = [{ label: "A", speechMs: 1, firstStartMs: 0, text: "leak" }];
    expect(() => VoiceSampleSchema.parse({ ...SAMPLE, speakers: extra })).toThrow();
  });
});

describe("SetSubjectSpeakerRequestSchema", () => {
  it("accepts a trimmed label and null for not sure", () => {
    expect(SetSubjectSpeakerRequestSchema.parse({ speaker: "  SPEAKER_01 " })).toEqual({ speaker: "SPEAKER_01" });
    expect(SetSubjectSpeakerRequestSchema.parse({ speaker: null })).toEqual({ speaker: null });
  });

  it("rejects blank, over-long, extra-field and missing requests", () => {
    expect(() => SetSubjectSpeakerRequestSchema.parse({ speaker: "   " })).toThrow();
    expect(() => SetSubjectSpeakerRequestSchema.parse({ speaker: "x".repeat(65) })).toThrow();
    expect(() => SetSubjectSpeakerRequestSchema.parse({ speaker: "A", subjectId: "x" })).toThrow();
    expect(() => SetSubjectSpeakerRequestSchema.parse({})).toThrow();
  });
});
