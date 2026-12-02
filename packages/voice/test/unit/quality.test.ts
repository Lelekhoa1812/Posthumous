import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { encodeWav } from "../../src/audio/wav";
import { ROUND_TRIP_PROBES, ROUND_TRIP_THRESHOLDS, scoreRoundTrip } from "../../src/metrics/index";
import { cloneRoundTripThresholds, DOD_VO4_TOKEN_BAR, evaluateClone } from "../../src/quality";
import { decideSpeakerCriterion, GENUINE_FLOOR_MIN_WINDOWS, SPEAKER_SIMILARITY_FLOOR, type SpeakerVerifier } from "../../src/speaker";
import type { Transcriber } from "../../src/stt";
import type { Synthesiser } from "../../src/tts";
import type { Transcript } from "../../src/types";

const ref = { provider: "fish_audio" as const, keyFp: "0123456789ab", voiceId: "voice" };
const ffmpegPresent = spawnSync("ffmpeg", ["-version"]).status === 0;

function transcript(text: string): Transcript {
  return {
    text,
    language: "en",
    languageProbability: 1,
    words: [],
    provider: "elevenlabs",
    keyFp: "0123456789ab",
  };
}

function fakePair(heard: (text: string) => string): { tts: Synthesiser; stt: Transcriber; spoken: string[] } {
  const spoken: string[] = [];
  const tts: Synthesiser = {
    async speak(_voice, text) {
      spoken.push(text);
      return { bytes: Uint8Array.from(text, (ch) => ch.charCodeAt(0)), mime: "audio/wav" };
    },
  };
  const stt: Transcriber = {
    async transcribe(audio) {
      const text = new TextDecoder().decode(audio.bytes);
      return transcript(heard(text));
    },
    async realtimeToken() {
      throw new Error("unused");
    },
  };
  return { tts, stt, spoken };
}

/** A WAV tone of `seconds`. Used where the speaker check needs real WAV probe lines. */
function toneWav(seconds: number, phase = 0): Uint8Array {
  const rate = 16_000;
  const samples = new Float32Array(Math.round(seconds * rate));
  for (let i = 0; i < samples.length; i += 1) samples[i] = Math.sin(i / 20 + phase) * 0.2;
  return encodeWav(samples, rate);
}

/**
 * Speaker fixture with WAV probes. Probe lines are 3.5 s tones (lines under 3 s are not judged for likeness, ADR 0011
 * amendment 2026-12-02) and get `probeCosine`. Every other clip (held-out windows) gets `windowCosine`. The probe set is
 * the clips the fake TTS returned, so identity tells them apart.
 */
function speakerFixture(probeCosine: number, windowCosine: number) {
  const probeClips = new Set<Uint8Array>();
  const textOf = new Map<Uint8Array, string>();
  const tts: Synthesiser = {
    async speak(_voice, text) {
      const bytes = toneWav(3.5, text.length);
      probeClips.add(bytes);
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
      return probeClips.has(clip) ? probeCosine : windowCosine;
    },
  };
  return { tts, stt, speaker };
}

describe("cloneRoundTripThresholds", () => {
  it("sets the DoD VO-4 token bar (0.08) for every line, keeps the character bars, and sets Vietnamese tone error to 0", () => {
    expect(DOD_VO4_TOKEN_BAR).toBe(0.08);
    expect(cloneRoundTripThresholds("en")).toEqual({ ...ROUND_TRIP_THRESHOLDS.en, maxTokenErrorRate: 0.08 });
    expect(cloneRoundTripThresholds("vi")).toEqual({ ...ROUND_TRIP_THRESHOLDS.vi, maxTokenErrorRate: 0.08, maxToneErrorRate: 0 });
    expect(ROUND_TRIP_THRESHOLDS.vi.maxToneErrorRate).toBe(0.05);
    const refText = `${"ba ".repeat(30)}má`.trim();
    const hypText = `${"ba ".repeat(30)}mà`.trim();
    expect(scoreRoundTrip(refText, hypText, "vi").pass).toBe(true);
    expect(scoreRoundTrip(refText, hypText, "vi", cloneRoundTripThresholds("vi")).pass).toBe(false);
  });

  it("fails a single line at 0.09 token error, which the old 0.10 per-line bar let through (V3-22)", () => {
    const text = "one two three four five six seven eight nine ten eleven";
    const heard = "one two three four five six seven eight nine ten eleven twelve";
    const score = scoreRoundTrip(text, heard, "en", cloneRoundTripThresholds("en"));
    expect(score.tokenErrorRate).toBeGreaterThan(0.08);
    expect(score.pass).toBe(false);
  });
});

describe("evaluateClone round trip", () => {
  it("runs every English probe when no cap is set", async () => {
    const pair = fakePair((text) => text);
    const result = await evaluateClone(pair.tts, pair.stt, ref, "en");
    expect(pair.spoken).toEqual([...ROUND_TRIP_PROBES.en]);
    expect(result.probes.every((probe) => probe.pass)).toBe(true);
    expect(result.pass).toBe(false);
  });

  it("fails when one probe fails, even if the mean token error stays under the bar", async () => {
    const probes = ROUND_TRIP_PROBES.en.slice(0, 3);
    const pair = fakePair((text) => (text === probes[0] ? text.replace("milk", "soup").replace("bread", "cake") : text));
    const result = await evaluateClone(pair.tts, pair.stt, ref, "en", { probes: 3 });
    expect(result.probes[0]?.pass).toBe(false);
    expect(result.probes[1]?.pass).toBe(true);
    expect(result.probes[2]?.pass).toBe(true);
    expect(result.meanTokenErrorRate).toBeLessThanOrEqual(DOD_VO4_TOKEN_BAR);
    expect(result.pass).toBe(false);
  });

  it("fails when the mean token error is above the token bar", async () => {
    const probes = ROUND_TRIP_PROBES.en.slice(0, 3);
    const pair = fakePair((text) => (probes.includes(text) ? text.replace("the", "a") : text));
    const result = await evaluateClone(pair.tts, pair.stt, ref, "en", { probes: 3, tokenBar: 0.01 });
    expect(result.probes.every((probe) => probe.pass)).toBe(true);
    expect(result.meanTokenErrorRate).toBeGreaterThan(0.01);
    expect(result.pass).toBe(false);
  });
});

describe("evaluateClone speaker criterion (V3-21)", () => {
  it("never passes a clone whose speaker check is not measured", async () => {
    const pair = fakePair((text) => text);
    const result = await evaluateClone(pair.tts, pair.stt, ref, "en", { probes: 2 });
    expect(result.probes.every((probe) => probe.pass)).toBe(true);
    expect(result.speakerSimilarity).toBe("not_measured");
    expect(result.speakerCriterion).toBe("not_measured");
    expect(result.flags).toEqual(["similarity_unmeasured"]);
    expect(result.pass).toBe(false);
  });

  it("stays not measured, and not a pass, when reference audio is missing", async () => {
    const pair = fakePair((text) => text);
    const speaker: SpeakerVerifier = {
      async similarity() {
        throw new Error("should not run");
      },
    };
    const result = await evaluateClone(pair.tts, pair.stt, ref, "en", { probes: 1, speaker });
    expect(result.speakerCriterion).toBe("not_measured");
    expect(result.pass).toBe(false);
  });

  it("fails the gate when a probe line is under its own length's floor", async () => {
    const fixture = speakerFixture(0.5, 0.8);
    const result = await evaluateClone(fixture.tts, fixture.stt, ref, "en", {
      probes: 2,
      speaker: fixture.speaker,
      referenceAudio: [toneWav(3)],
      heldOutAudio: [toneWav(90)],
    });
    expect(result.speakerCriterion).toBe("fail");
    expect(result.speakerFloor).toBe(0.8);
    expect(result.pass).toBe(false);
  });

  it("passes when every line clears the floor of its own length and the round trip is clean", async () => {
    const fixture = speakerFixture(0.9, 0.8);
    const result = await evaluateClone(fixture.tts, fixture.stt, ref, "en", {
      probes: 2,
      speaker: fixture.speaker,
      referenceAudio: [toneWav(3)],
      heldOutAudio: [toneWav(90)],
    });
    expect(result.speakerCriterion).toBe("pass");
    expect(result.speakerSimilarity).toBe(0.9);
    expect(result.speakerWindowCount).toBeGreaterThanOrEqual(GENUINE_FLOOR_MIN_WINDOWS);
    expect(result.probes.every((p) => p.pass)).toBe(true);
    expect(result.pass).toBe(true);
    expect(result.flags).toEqual([]);
  });

  it("is not measured when the held-out audio cannot supply enough windows of the probe length", async () => {
    const fixture = speakerFixture(0.9, 0.8);
    const result = await evaluateClone(fixture.tts, fixture.stt, ref, "en", {
      probes: 2,
      speaker: fixture.speaker,
      referenceAudio: [toneWav(3)],
      heldOutAudio: [toneWav(20)],
    });
    expect(result.speakerCriterion).toBe("not_measured");
    expect(result.speakerReason).toBe("too_few_windows");
    expect(result.pass).toBe(false);
  });

  it("refuses an unmeasured line as a pass when the MP3 probe cannot be decoded and ffmpeg is missing", async () => {
    const mp3 = Uint8Array.from([0xff, 0xfb, 0x90, 0xc4, 0x00, 0x00, 0x00, 0x00]);
    const pair = fakePair((text) => text);
    const tts: Synthesiser = {
      async speak() {
        return { bytes: mp3, mime: "audio/mpeg" };
      },
    };
    const speaker: SpeakerVerifier = {
      async similarity() {
        return 0.9;
      },
    };
    const priorPath = process.env.PATH;
    process.env.PATH = "";
    try {
      await expect(evaluateClone(tts, pair.stt, ref, "en", { probes: 1, speaker, referenceAudio: [toneWav(1)] })).rejects.toMatchObject({
        code: "not_configured",
      });
    } finally {
      process.env.PATH = priorPath;
    }
  });

  it.skipIf(!ffmpegPresent)("does not throw not_riff when the probe body is an undecodable mp3, and records it as not measured", async () => {
    const mp3 = Uint8Array.from([0xff, 0xfb, 0x90, 0xc4, 0x00, 0x00, 0x00, 0x00]);
    const pair = fakePair((text) => text);
    const tts: Synthesiser = {
      async speak() {
        return { bytes: mp3, mime: "audio/mpeg" };
      },
    };
    const speaker: SpeakerVerifier = {
      async similarity() {
        throw new Error("speaker audio is not 16-bit WAV PCM (not_riff)");
      },
    };
    const result = await evaluateClone(tts, pair.stt, ref, "en", {
      probes: 1,
      speaker,
      referenceAudio: [new Uint8Array([1, 2, 3, 4])],
    });
    expect(result.speakerCriterion).toBe("not_measured");
    expect(result.flags).toEqual(["similarity_unmeasured"]);
  });
});

describe("decideSpeakerCriterion (length-matched)", () => {
  const windows = (n: number, cos: number) => Array.from({ length: n }, () => cos);

  it("fails one line under the floor of its own length, even when the median would pass", () => {
    const byLength = new Map([
      [3500, windows(GENUINE_FLOOR_MIN_WINDOWS, 0.75)],
      [3000, windows(GENUINE_FLOOR_MIN_WINDOWS, 0.7)],
    ]);
    const decision = decideSpeakerCriterion(
      [
        { lengthMs: 3500, cosine: 0.95 },
        { lengthMs: 3000, cosine: 0.6 },
      ],
      byLength,
    );
    expect(decision.speakerCriterion).toBe("fail");
    expect(decision.speakerSimilarity).toBe(0.6);
    expect(decision.floor).toBe(0.75);
  });

  it("judges each line against the floor of its own length, not a longer line's floor", () => {
    const byLength = new Map([
      [3500, windows(GENUINE_FLOOR_MIN_WINDOWS, 0.85)],
      [3000, windows(GENUINE_FLOOR_MIN_WINDOWS, 0.5)],
    ]);
    const decision = decideSpeakerCriterion(
      [
        { lengthMs: 3500, cosine: 0.9 },
        { lengthMs: 3000, cosine: 0.55 },
      ],
      byLength,
    );
    expect(decision.speakerCriterion).toBe("pass");
  });

  it("returns not_measured when the windows of a length are too few or the genuine minimum is below 0.25", () => {
    const short = decideSpeakerCriterion([{ lengthMs: 3500, cosine: 0.9 }], new Map([[3500, windows(GENUINE_FLOOR_MIN_WINDOWS - 1, 0.8)]]));
    expect(short.speakerCriterion).toBe("not_measured");
    expect(short.reason).toBe("too_few_windows");
    expect(short.floor).toBeNull();

    const unstable = decideSpeakerCriterion(
      [{ lengthMs: 3500, cosine: 0.9 }],
      new Map([[3500, Array.from({ length: GENUINE_FLOOR_MIN_WINDOWS }, (_, i) => (i === 0 ? 0.2 : 0.8))]]),
    );
    expect(unstable.speakerCriterion).toBe("not_measured");
    expect(unstable.reason).toBe("reference_unstable");
    expect(unstable.floor).toBeLessThan(SPEAKER_SIMILARITY_FLOOR);
  });

  it("is not measured with no probe lines", () => {
    expect(decideSpeakerCriterion([], new Map()).speakerCriterion).toBe("not_measured");
  });
});
