import { describe, expect, it } from "vitest";
import { ROUND_TRIP_PROBES, ROUND_TRIP_THRESHOLDS, scoreRoundTrip } from "../../src/metrics/index";
import { cloneRoundTripThresholds, evaluateClone } from "../../src/quality";
import { decideSpeakerCriterion, GENUINE_FLOOR_MIN_WINDOWS, type SpeakerVerifier } from "../../src/speaker";
import type { Transcriber } from "../../src/stt";
import type { Synthesiser } from "../../src/tts";
import type { Transcript } from "../../src/types";

const ref = { provider: "fish_audio" as const, keyFp: "0123456789ab", voiceId: "voice" };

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

describe("cloneRoundTripThresholds", () => {
  it("keeps the English bars and sets Vietnamese tone error to 0", () => {
    expect(cloneRoundTripThresholds("en")).toEqual(ROUND_TRIP_THRESHOLDS.en);
    expect(cloneRoundTripThresholds("vi").maxTokenErrorRate).toBe(ROUND_TRIP_THRESHOLDS.vi.maxTokenErrorRate);
    expect(cloneRoundTripThresholds("vi").maxCharErrorRate).toBe(ROUND_TRIP_THRESHOLDS.vi.maxCharErrorRate);
    expect(cloneRoundTripThresholds("vi").maxToneErrorRate).toBe(0);
    expect(ROUND_TRIP_THRESHOLDS.vi.maxToneErrorRate).toBe(0.05);
    const refText = `${"ba ".repeat(30)}má`.trim();
    const hypText = `${"ba ".repeat(30)}mà`.trim();
    expect(scoreRoundTrip(refText, hypText, "vi").pass).toBe(true);
    expect(scoreRoundTrip(refText, hypText, "vi", cloneRoundTripThresholds("vi")).pass).toBe(false);
  });
});

describe("evaluateClone", () => {
  it("runs every English probe when no cap is set", async () => {
    const pair = fakePair((text) => text);
    const result = await evaluateClone(pair.tts, pair.stt, ref, "en");
    expect(pair.spoken).toEqual([...ROUND_TRIP_PROBES.en]);
    expect(result.pass).toBe(true);
    expect(result.probes.every((probe) => probe.pass)).toBe(true);
  });

  it("fails when one probe fails, even if the mean token error stays under the bar", async () => {
    const probes = ROUND_TRIP_PROBES.en.slice(0, 3);
    const pair = fakePair((text) => (text === probes[0] ? text.replace("milk", "soup").replace("bread", "cake") : text));
    const result = await evaluateClone(pair.tts, pair.stt, ref, "en", { probes: 3 });
    expect(result.probes[0]?.pass).toBe(false);
    expect(result.probes[1]?.pass).toBe(true);
    expect(result.probes[2]?.pass).toBe(true);
    expect(result.meanTokenErrorRate).toBeLessThanOrEqual(0.1);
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

  it("reports an unmeasured speaker score and does not call that a pass", async () => {
    const pair = fakePair((text) => text);
    const result = await evaluateClone(pair.tts, pair.stt, ref, "en", { probes: 2 });
    expect(result.pass).toBe(true);
    expect(result.speakerSimilarity).toBe("not_measured");
    expect(result.speakerCriterion).toBe("not_measured");
    expect(result.flags).toEqual(["similarity_unmeasured"]);
  });

  it("fails the gate when a measured cosine is under the floor", async () => {
    const pair = fakePair((text) => text);
    const speaker: SpeakerVerifier = {
      async similarity() {
        return 0.1;
      },
    };
    const result = await evaluateClone(pair.tts, pair.stt, ref, "en", {
      probes: 2,
      speaker,
      referenceAudio: [new Uint8Array([1, 2, 3])],
      genuineHeldOutCloud: Array.from({ length: GENUINE_FLOOR_MIN_WINDOWS }, () => 0.8),
    });
    expect(result.speakerSimilarity).toBe(0.1);
    expect(result.speakerCriterion).toBe("fail");
    expect(result.flags).toEqual([]);
    expect(result.pass).toBe(false);
  });

  it("passes when the round trip is clean and the measured cosine clears the floor", async () => {
    const pair = fakePair((text) => text);
    const seen: Uint8Array[] = [];
    const speaker: SpeakerVerifier = {
      async similarity(reference, clip) {
        expect(reference).toHaveLength(1);
        seen.push(clip);
        return 0.91;
      },
    };
    const result = await evaluateClone(pair.tts, pair.stt, ref, "en", {
      probes: 2,
      speaker,
      referenceAudio: [new Uint8Array([9])],
      speakerFloor: 0.4,
    });
    expect(seen).toHaveLength(2);
    expect(result.speakerSimilarity).toBe(0.91);
    expect(result.speakerCriterion).toBe("pass");
    expect(result.pass).toBe(true);
    expect(result.flags).toEqual([]);
  });

  it("does not throw not_riff when the probe body is mp3", async () => {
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

  it("fails one line under the person's floor even when the median would pass", () => {
    const cloud = Array.from({ length: GENUINE_FLOOR_MIN_WINDOWS }, () => 0.75);
    const decision = decideSpeakerCriterion({ perLineScores: [0.95, 0.6], genuineHeldOutCloud: cloud });
    expect(decision.speakerCriterion).toBe("fail");
    expect(decision.floor).toBe(0.75);
    expect(decision.speakerSimilarity).toBe(0.6);
    const clear = decideSpeakerCriterion({ perLineScores: [0.75, 0.8, 0.91], genuineHeldOutCloud: cloud });
    expect(clear.speakerCriterion).toBe("pass");
    expect(clear.speakerSimilarity).toBe(0.75);
  });

  it("returns not_measured when the held-out cloud is too small or below 0.25", () => {
    const short = decideSpeakerCriterion({
      perLineScores: [0.9],
      genuineHeldOutCloud: Array.from({ length: GENUINE_FLOOR_MIN_WINDOWS - 1 }, () => 0.8),
    });
    expect(short.speakerCriterion).toBe("not_measured");
    expect(short.reason).toBe("too_few_windows");
    expect(short.floor).toBeNull();
    const unstable = decideSpeakerCriterion({
      perLineScores: [0.9, 0.9],
      genuineHeldOutCloud: Array.from({ length: GENUINE_FLOOR_MIN_WINDOWS }, (_, index) => (index === 0 ? 0.2 : 0.8)),
    });
    expect(unstable.speakerCriterion).toBe("not_measured");
    expect(unstable.reason).toBe("reference_unstable");
    expect(unstable.floor).toBeLessThan(0.25);
  });

  it("stays not measured when reference audio is missing", async () => {
    const pair = fakePair((text) => text);
    const speaker: SpeakerVerifier = {
      async similarity() {
        throw new Error("should not run");
      },
    };
    const result = await evaluateClone(pair.tts, pair.stt, ref, "en", { probes: 1, speaker });
    expect(result.speakerSimilarity).toBe("not_measured");
    expect(result.speakerCriterion).toBe("not_measured");
    expect(result.pass).toBe(true);
  });
});
