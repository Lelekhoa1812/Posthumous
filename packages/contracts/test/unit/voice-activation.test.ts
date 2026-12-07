import { describe, expect, it } from "vitest";
import { TONE_PREVIEW_IDS, VoiceQualitySchema, activationGaps } from "../../src/voice";

const PROBES = [{ pass: true }, { pass: true }];

const ready = {
  cutAccepted: true,
  spokenLanguages: ["en"] as const,
  playedPreviewIds: [] as string[],
  probes: PROBES,
  roundTripPass: true,
  speakerCriterion: "pass" as const,
};

describe("activationGaps", () => {
  it("returns no gaps only when every check passes", () => {
    expect(activationGaps(ready)).toEqual([]);
  });

  it("names each missing check", () => {
    expect(activationGaps({ ...ready, cutAccepted: false })).toContain("cut_not_accepted");
    expect(
      activationGaps({
        ...ready,
        spokenLanguages: ["vi"],
        playedPreviewIds: TONE_PREVIEW_IDS.slice(0, 5),
      }),
    ).toContain("tone_lines_unplayed");
    expect(activationGaps({ ...ready, probes: [{ pass: false }] })).toContain("round_trip_failed");
    expect(activationGaps({ ...ready, roundTripPass: false })).toContain("round_trip_failed");
    expect(activationGaps({ ...ready, probes: [] })).toContain("round_trip_failed");
    expect(activationGaps({ ...ready, speakerCriterion: "not_measured" })).toContain("speaker_not_measured");
    expect(activationGaps({ ...ready, speakerCriterion: null })).toContain("speaker_not_measured");
    expect(activationGaps({ ...ready, speakerCriterion: "fail" })).toContain("speaker_failed");
  });

  it("does not require tone lines for English only", () => {
    expect(activationGaps(ready)).not.toContain("tone_lines_unplayed");
  });

  it("clears the tone check once every carrier was played", () => {
    const gaps = activationGaps({
      ...ready,
      spokenLanguages: ["en", "vi"],
      playedPreviewIds: [...TONE_PREVIEW_IDS],
    });
    expect(gaps).not.toContain("tone_lines_unplayed");
  });
});

describe("VoiceQualitySchema", () => {
  const oldRow = {
    lang: "en",
    pass: true,
    meanTokenErrorRate: 0.02,
    meanToneErrorRate: null,
    probes: [
      { probe: 0, tokenErrorRate: 0.02, charErrorRate: 0.01, toneErrorRate: null, scriptOk: true, pass: true },
    ],
    evaluatedAt: "2026-12-01T00:00:00.000Z",
  };

  it("still parses a quality row from before the gate", () => {
    expect(VoiceQualitySchema.parse(oldRow).speakerCriterion).toBeUndefined();
  });

  it("accepts the acoustic F0 tone rate that the clone evaluator emits on every probe", () => {
    const probe = { probe: 0, lang: "vi" as const, tokenErrorRate: 0, charErrorRate: 0, toneErrorRate: 0, f0ToneErrorRate: 0.12, scriptOk: true, pass: true };
    const parsed = VoiceQualitySchema.parse({ ...oldRow, probes: [probe, { ...probe, probe: 1, lang: "en" as const, f0ToneErrorRate: null }] });
    expect(parsed.probes[0]?.f0ToneErrorRate).toBe(0.12);
    expect(parsed.probes[1]?.f0ToneErrorRate).toBeNull();
  });

  it("stores the gate fields", () => {
    const parsed = VoiceQualitySchema.parse({
      ...oldRow,
      roundTripPass: true,
      speakerSimilarity: null,
      speakerCriterion: "not_measured",
      flags: ["similarity_unmeasured", "held_out_short"],
      spokenLanguages: ["en"],
      cut: {
        verification: "unverified",
        spans: [{ sampleId: "11111111-1111-4111-8111-111111111111", startMs: 0, endMs: 60_000 }],
        totalMs: 60_000,
        sha256: "ab".repeat(32),
        objectKey: "ws/a/voice/b/cut/c.wav",
        heldOutMs: 20_000,
        acceptedBy: null,
        acceptedAt: null,
      },
      playedLines: [],
    });
    expect(parsed.speakerCriterion).toBe("not_measured");
    expect(parsed.cut?.totalMs).toBe(60_000);
    expect(parsed.speakerFloor).toBeUndefined();
  });

  it("keeps a row that stores the genuine floor", () => {
    const parsed = VoiceQualitySchema.parse({
      ...oldRow,
      speakerSimilarity: 0.591,
      speakerCriterion: "fail",
      speakerFloor: 0.75,
      speakerWindowCount: 10,
    });
    expect(activationGaps({ ...ready, speakerCriterion: parsed.speakerCriterion })).toContain("speaker_failed");
    const unstable = VoiceQualitySchema.parse({
      ...oldRow,
      speakerCriterion: "not_measured",
      speakerFloor: 0.2,
      speakerWindowCount: 8,
      speakerReason: "reference_unstable",
    });
    expect(activationGaps({ ...ready, speakerCriterion: unstable.speakerCriterion })).toContain("speaker_not_measured");
    const few = VoiceQualitySchema.parse({
      ...oldRow,
      speakerCriterion: "not_measured",
      speakerWindowCount: 2,
      speakerReason: "too_few_windows",
    });
    expect(activationGaps({ ...ready, speakerCriterion: few.speakerCriterion })).toContain("speaker_not_measured");
  });
});
