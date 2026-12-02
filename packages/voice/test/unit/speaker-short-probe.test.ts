import { describe, expect, it } from "vitest";
import { encodeWav } from "../../src/audio/wav";
import { ROUND_TRIP_PROBES } from "../../src/metrics/index";
import { evaluateClone } from "../../src/quality";
import { decideSpeakerCriterion, GENUINE_FLOOR_MIN_WINDOWS, SPEAKER_MIN_PROBE_MS, type SpeakerVerifier } from "../../src/speaker";
import type { Transcriber } from "../../src/stt";
import type { Synthesiser } from "../../src/tts";
import type { Transcript } from "../../src/types";

// ADR 0011 amendment 2026-12-02: probe lines shorter than 3 s are not judged for speaker likeness.
const ref = { provider: "fish_audio" as const, keyFp: "0123456789ab", voiceId: "voice" };
const RATE = 16_000;

function transcript(text: string): Transcript {
  return { text, language: "vi", languageProbability: 1, words: [], provider: "elevenlabs", keyFp: "0123456789ab" };
}

function toneWav(seconds: number): Uint8Array {
  const samples = new Float32Array(Math.round(seconds * RATE));
  for (let i = 0; i < samples.length; i += 1) samples[i] = Math.sin(i / 20) * 0.2;
  return encodeWav(samples, RATE);
}

/**
 * Probe i is spoken as a tone of `seconds[i]` and scores `cosines[i]`. Held-out windows (every other clip) score `windowCosine`.
 * Probes are identified by identity, so a window of the same length is never mistaken for a probe.
 */
function fixture(lang: "en" | "vi", seconds: number[], cosines: number[], windowCosine: number) {
  const probeClips = new Map<Uint8Array, number>();
  const textOf = new Map<Uint8Array, string>();
  const probeTexts = ROUND_TRIP_PROBES[lang];
  const tts: Synthesiser = {
    async speak(_voice, text) {
      const index = probeTexts.indexOf(text);
      const bytes = toneWav(seconds[index] ?? 1);
      probeClips.set(bytes, index);
      textOf.set(bytes, text);
      return { bytes, mime: "audio/wav" };
    },
  };
  const stt: Transcriber = {
    async transcribe(audio) {
      return transcript(textOf.get(audio.bytes) ?? "");
    },
    async realtimeToken() {
      throw new Error("unused");
    },
  };
  const speaker: SpeakerVerifier = {
    async similarity(_reference, clip) {
      const index = probeClips.get(clip);
      return index === undefined ? windowCosine : (cosines[index] ?? 0);
    },
  };
  // 100 s held out: 100 windows of 1 s and 25 windows of 4 s, enough for the floor of each length.
  const heldOutAudio = [toneWav(100)];
  const referenceAudio = [toneWav(5)];
  return { tts, stt, speaker, heldOutAudio, referenceAudio };
}

describe("speaker likeness excludes probe lines under 3 s (ADR 0011 amendment 2026-12-02)", () => {
  it("does not let a short Vietnamese tone line with low likeness block the gate", async () => {
    const f = fixture("vi", [1.0, 4.0], [0.2, 0.9], 0.8);
    const result = await evaluateClone(f.tts, f.stt, ref, "vi", {
      probes: 2,
      speaker: f.speaker,
      referenceAudio: f.referenceAudio,
      heldOutAudio: f.heldOutAudio,
    });
    expect(result.speakerCriterion).toBe("pass");
    expect(result.speakerSimilarity).toBe(0.9);
    expect(result.speakerReason).toBeNull();
    expect(result.probes[0]?.likenessReason).toBe("too_short_for_likeness");
    expect(result.probes[0]?.pass).toBe(true);
    expect(result.probes[1]?.likenessReason).toBeUndefined();
    expect(result.pass).toBe(true);
  });

  it("still blocks when a line of 3 s or more is below the floor of its own length", async () => {
    const f = fixture("vi", [4.0, 1.0], [0.5, 0.9], 0.8);
    const result = await evaluateClone(f.tts, f.stt, ref, "vi", {
      probes: 2,
      speaker: f.speaker,
      referenceAudio: f.referenceAudio,
      heldOutAudio: f.heldOutAudio,
    });
    expect(result.speakerCriterion).toBe("fail");
    expect(result.probes[0]?.likenessReason).toBeUndefined();
    expect(result.probes[1]?.likenessReason).toBe("too_short_for_likeness");
    expect(result.pass).toBe(false);
  });

  it("is not_measured, never pass, when every probe line is short", async () => {
    const f = fixture("vi", [1.0, 2.0], [0.9, 0.9], 0.8);
    const result = await evaluateClone(f.tts, f.stt, ref, "vi", {
      probes: 2,
      speaker: f.speaker,
      referenceAudio: f.referenceAudio,
      heldOutAudio: f.heldOutAudio,
    });
    expect(result.speakerCriterion).toBe("not_measured");
    expect(result.speakerSimilarity).toBe("not_measured");
    expect(result.speakerReason).toBe("too_short_for_likeness");
    expect(result.probes.every((probe) => probe.likenessReason === "too_short_for_likeness")).toBe(true);
    expect(result.pass).toBe(false);
  });
});

describe("decideSpeakerCriterion with short lines", () => {
  const windows = (n: number, cos: number) => Array.from({ length: n }, () => cos);

  it("uses 3 s as the boundary: 3000 ms is judged, 2999 ms is not", () => {
    expect(SPEAKER_MIN_PROBE_MS).toBe(3000);
    const byLength = new Map([
      [3000, windows(GENUINE_FLOOR_MIN_WINDOWS, 0.8)],
      [2999, windows(GENUINE_FLOOR_MIN_WINDOWS, 0.8)],
    ]);
    const decision = decideSpeakerCriterion(
      [
        { lengthMs: 3000, cosine: 0.5 },
        { lengthMs: 2999, cosine: 0.1 },
      ],
      byLength,
    );
    expect(decision.speakerCriterion).toBe("fail");
    expect(decision.excludedLineIndexes).toEqual([1]);
  });

  it("reports excluded line indexes and ignores short-line windows", () => {
    const byLength = new Map([[4000, windows(GENUINE_FLOOR_MIN_WINDOWS, 0.8)]]);
    const decision = decideSpeakerCriterion(
      [
        { lengthMs: 900, cosine: 0.05 },
        { lengthMs: 4000, cosine: 0.85 },
        { lengthMs: 1500, cosine: Number.NaN },
      ],
      byLength,
    );
    expect(decision.speakerCriterion).toBe("pass");
    expect(decision.speakerSimilarity).toBe(0.85);
    expect(decision.excludedLineIndexes).toEqual([0, 2]);
    expect(decision.windowCount).toBe(GENUINE_FLOOR_MIN_WINDOWS);
  });

  it("is not_measured with too_short_for_likeness when no line is 3 s or more", () => {
    const decision = decideSpeakerCriterion(
      [
        { lengthMs: 1200, cosine: 0.9 },
        { lengthMs: 2500, cosine: 0.9 },
      ],
      new Map([
        [1200, windows(GENUINE_FLOOR_MIN_WINDOWS, 0.8)],
        [2500, windows(GENUINE_FLOOR_MIN_WINDOWS, 0.8)],
      ]),
    );
    expect(decision.speakerCriterion).toBe("not_measured");
    expect(decision.speakerSimilarity).toBe("not_measured");
    expect(decision.reason).toBe("too_short_for_likeness");
    expect(decision.floor).toBeNull();
    expect(decision.excludedLineIndexes).toEqual([0, 1]);
  });
});
