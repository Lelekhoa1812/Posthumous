import { describe, expect, it } from "vitest";
import { encodeWav } from "../../src/audio/wav";
import { ROUND_TRIP_PROBES } from "../../src/metrics/index";
import { evaluateClone } from "../../src/quality";
import { GENUINE_FLOOR_MIN_WINDOWS, type SpeakerVerifier } from "../../src/speaker";
import { heldOutWindowsOfLength, REFERENCE_CHUNK_MS, scoreHeldOutWindows, trainingReferenceWavs, wavDurationMs } from "../../src/speaker-cloud";
import type { Transcriber } from "../../src/stt";
import type { Synthesiser } from "../../src/tts";

const RATE = 16_000;

function tone(seconds: number, amplitude = 0.2): Uint8Array {
  const samples = new Float32Array(Math.round(RATE * seconds));
  for (let index = 0; index < samples.length; index += 1) samples[index] = Math.sin(index / 20) * amplitude;
  return encodeWav(samples, RATE);
}

describe("training reference (speaker check)", () => {
  it("cuts the training audio into chunks of at most 30 s and drops a sub-0.5 s remainder", () => {
    expect(REFERENCE_CHUNK_MS).toBe(30_000);
    const seconds70 = new Float32Array(RATE * 70);
    const chunks = trainingReferenceWavs(seconds70, RATE);
    expect(chunks.map((chunk) => wavDurationMs(chunk))).toEqual([30_000, 30_000, 10_000]);

    const withTinyTail = new Float32Array(RATE * 60 + Math.round(RATE * 0.2));
    expect(trainingReferenceWavs(withTinyTail, RATE)).toHaveLength(2);
  });

  it("never yields a chunk longer than the ECAPA 96 s limit", () => {
    const long = new Float32Array(RATE * 200);
    for (const chunk of trainingReferenceWavs(long, RATE)) {
      expect(wavDurationMs(chunk)!).toBeLessThanOrEqual(96_000);
    }
  });
});

describe("held-out windows", () => {
  it("cuts non-overlapping windows of exactly the requested length and drops the remainder", () => {
    const windows = heldOutWindowsOfLength([tone(10)], 3_000);
    expect(windows).toHaveLength(3);
    for (const window of windows) expect(wavDurationMs(window)).toBe(3_000);
  });

  it("gives windows of a 900 ms line length separately from a 3 s length", () => {
    const pieces = [tone(10)];
    expect(heldOutWindowsOfLength(pieces, 900)).toHaveLength(11);
    expect(heldOutWindowsOfLength(pieces, 3_000)).toHaveLength(3);
  });

  it("skips pieces that are not readable WAV", () => {
    const junk = new Uint8Array([1, 2, 3, 4]);
    expect(heldOutWindowsOfLength([junk, tone(4)], 2_000)).toHaveLength(2);
  });
});

describe("scoreHeldOutWindows", () => {
  it("scores every window against the same reference the probes use, and never against the held-out piece itself", async () => {
    const reference = [tone(6), tone(4)];
    const pieces = [tone(4)];
    const seen: (readonly Uint8Array[])[] = [];
    const speaker: SpeakerVerifier = {
      async similarity(refs) {
        seen.push(refs);
        return 0.8;
      },
    };
    const scores = await scoreHeldOutWindows(speaker, reference, pieces, 2_000);
    expect(scores).toEqual([0.8, 0.8]);
    expect(seen).toHaveLength(2);
    for (const refs of seen) expect(refs).toBe(reference);
  });
});

describe("evaluateClone speaker gate with held-out windows", () => {
  it("passes when every probe line clears the floor of its own length", async () => {
    const reference = [tone(6), tone(4)];
    const heldOut = [tone(90)]; // 25 windows of 3.5 s
    const probeText = ROUND_TRIP_PROBES.en[0]!;
    const seenRefs: (readonly Uint8Array[])[] = [];
    const speaker: SpeakerVerifier = {
      async similarity(refs) {
        seenRefs.push(refs);
        return 0.8;
      },
    };
    const tts: Synthesiser = {
      async speak() {
        return { bytes: tone(3.5), mime: "audio/wav" };
      },
    };
    const stt: Transcriber = {
      async transcribe() {
        return { text: probeText, language: "en", languageProbability: 1, words: [], provider: "elevenlabs", keyFp: "0123456789ab" };
      },
      async realtimeToken() {
        throw new Error("unused");
      },
    };
    const result = await evaluateClone(tts, stt, { provider: "fish_audio", keyFp: "0123456789ab", voiceId: "voice" }, "en", {
      probes: 1,
      speaker,
      referenceAudio: reference,
      heldOutAudio: heldOut,
    });
    expect(seenRefs.every((refs) => refs === reference)).toBe(true);
    expect(result.speakerWindowCount).toBe(GENUINE_FLOOR_MIN_WINDOWS);
    expect(result.speakerCriterion).toBe("pass");
    expect(result.pass).toBe(true);
  });

  it("is not measured, and never passes, when the held-out audio is too short for the window count", async () => {
    const tts: Synthesiser = {
      async speak() {
        return { bytes: tone(3.5), mime: "audio/wav" };
      },
    };
    const stt: Transcriber = {
      async transcribe() {
        return { text: ROUND_TRIP_PROBES.en[0]!, language: "en", languageProbability: 1, words: [], provider: "elevenlabs", keyFp: "0123456789ab" };
      },
      async realtimeToken() {
        throw new Error("unused");
      },
    };
    const speaker: SpeakerVerifier = { async similarity() { return 0.99; } };
    const result = await evaluateClone(tts, stt, { provider: "fish_audio", keyFp: "0123456789ab", voiceId: "voice" }, "en", {
      probes: 1,
      speaker,
      referenceAudio: [tone(6)],
      heldOutAudio: [tone(10)],
    });
    expect(result.speakerCriterion).toBe("not_measured");
    expect(result.speakerReason).toBe("too_few_windows");
    expect(result.pass).toBe(false);
  });
});
