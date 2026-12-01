import { describe, expect, it } from "vitest";
import { encodeWav } from "../../src/audio/wav";
import { evaluateClone } from "../../src/quality";
import { GENUINE_FLOOR_MIN_WINDOWS, type SpeakerVerifier } from "../../src/speaker";
import { scoreGenuineHeldOutCloud } from "../../src/speaker-cloud";
import type { Transcriber } from "../../src/stt";
import type { Synthesiser } from "../../src/tts";

function tone(seconds: number): Uint8Array {
  const sampleRate = 16_000;
  const samples = new Float32Array(sampleRate * seconds);
  for (let index = 0; index < samples.length; index += 1) samples[index] = Math.sin(index / 20) * 0.2;
  return encodeWav(samples, sampleRate);
}

describe("genuine held-out cloud", () => {
  it("scores every window against the same reference the probes use", async () => {
    const reference = [tone(6), tone(4)];
    const seen: (readonly Uint8Array[])[] = [];
    const speaker: SpeakerVerifier = {
      async similarity(refs) {
        seen.push(refs);
        expect(refs).toBe(reference);
        return 0.8;
      },
    };
    const cloud = await scoreGenuineHeldOutCloud(speaker, reference);
    expect(cloud).toEqual([0.8, 0.8]);
    expect(seen).toHaveLength(2);

    const probe = tone(2);
    const tts: Synthesiser = {
      async speak() {
        return { bytes: probe, mime: "audio/wav" };
      },
    };
    const stt: Transcriber = {
      async transcribe() {
        return { text: "hello", language: "en", languageProbability: 1, words: [], provider: "elevenlabs", keyFp: "0123456789ab" };
      },
      async realtimeToken() {
        throw new Error("unused");
      },
    };
    const result = await evaluateClone(tts, stt, { provider: "fish_audio", keyFp: "0123456789ab", voiceId: "voice" }, "en", {
      probes: 1,
      speaker,
      referenceAudio: reference,
      genuineHeldOutCloud: Array.from({ length: GENUINE_FLOOR_MIN_WINDOWS }, () => 0.8),
    });
    expect(seen.at(-1)).toBe(reference);
    expect(result.speakerWindowCount).toBe(GENUINE_FLOOR_MIN_WINDOWS);
    expect(result.speakerCriterion).toBe("pass");
  });
});
