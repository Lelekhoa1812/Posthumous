import { describe, expect, it } from "vitest";
import {
  STREAM_DEFAULT_SAMPLE_RATE,
  StreamingLoudnessNormaliser,
  measureLoudness,
  truePeakDbtp,
} from "../../src/index";

const RATE = STREAM_DEFAULT_SAMPLE_RATE;

/** Synthetic speech-like signal (formants + syllable modulation + consonant noise) calibrated to `targetLufs`. */
function calibratedSpeech(seconds: number, targetLufs: number, seedInit = 1337, sampleRate = RATE): Float32Array {
  const n = Math.round(seconds * sampleRate);
  const raw = new Float32Array(n);
  let seed = seedInit >>> 0;
  const nextRand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000 * 2 - 1;
  };
  for (let i = 0; i < n; i += 1) {
    const t = i / sampleRate;
    const syllableEnv = 0.55 + 0.45 * Math.sin(2 * Math.PI * 3.8 * t);
    const fundamental = Math.sin(2 * Math.PI * 165 * t);
    const formant1 = 0.6 * Math.sin(2 * Math.PI * 520 * t);
    const formant2 = 0.35 * Math.sin(2 * Math.PI * 1480 * t);
    const fricative = 0.15 * nextRand();
    raw[i] = (fundamental + formant1 + formant2 + fricative) * syllableEnv * 0.1;
  }
  const current = measureLoudness(raw, sampleRate).integratedLufs;
  const scale = 10 ** ((targetLufs - current) / 20);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    out[i] = Math.max(-0.999, Math.min(0.999, (raw[i] ?? 0) * scale));
  }
  return out;
}

function floatToPcm16(samples: Float32Array): Uint8Array {
  const out = new Uint8Array(samples.length * 2);
  const view = new DataView(out.buffer);
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i] ?? 0));
    const int16 = Math.max(-32768, Math.min(32767, Math.round(clamped * 32767)));
    view.setInt16(i * 2, int16, true);
  }
  return out;
}

function pcm16ToFloat(bytes: Uint8Array): Float32Array {
  const count = Math.floor(bytes.byteLength / 2);
  const out = new Float32Array(count);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < count; i += 1) {
    out[i] = view.getInt16(i * 2, true) / 32768;
  }
  return out;
}

function concatBytes(chunks: readonly Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.byteLength, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}

function runStream(
  pcm: Uint8Array,
  chunkSizes: readonly number[],
  normaliser = new StreamingLoudnessNormaliser({ sampleRate: RATE }),
): { outPcm: Uint8Array; samples: Float32Array; normaliser: StreamingLoudnessNormaliser } {
  const parts: Uint8Array[] = [];
  let pos = 0;
  let step = 0;
  while (pos < pcm.byteLength) {
    const size = chunkSizes[step % chunkSizes.length] ?? 2048;
    step += 1;
    const slice = pcm.subarray(pos, Math.min(pcm.byteLength, pos + size));
    pos += slice.byteLength;
    const emitted = normaliser.push(slice);
    if (emitted.byteLength > 0) parts.push(emitted);
  }
  const tail = normaliser.flush();
  if (tail.byteLength > 0) parts.push(tail);
  const outPcm = concatBytes(parts);
  return { outPcm, samples: pcm16ToFloat(outPcm), normaliser };
}

describe("StreamingLoudnessNormaliser", () => {
  it.each([-30, -24, -16, -8])(
    "normalises synthetic speech at %i LUFS into [-17.5, -14.5] LUFS with true peak <= -1.0 dBTP",
    (inputLufs) => {
      const input = calibratedSpeech(3.5, inputLufs, 100 + Math.abs(inputLufs));
      const { samples, normaliser } = runStream(floatToPcm16(input), [1600, 3200, 2400, 4096]);
      const stats = normaliser.stats();
      const measured = measureLoudness(samples, RATE);

      expect(stats.samplesIn).toBe(input.length);
      expect(stats.samplesOut).toBe(input.length);
      expect(samples.length).toBe(input.length);
      expect(samples.every((s) => Number.isFinite(s))).toBe(true);
      expect(measured.integratedLufs).toBeGreaterThanOrEqual(-17.5);
      expect(measured.integratedLufs).toBeLessThanOrEqual(-14.5);
      expect(measured.truePeakDbtp).toBeLessThanOrEqual(-1.0);
      expect(stats.maxTruePeakDbtp).toBeLessThanOrEqual(-1.0);
      expect(Number.isFinite(stats.anchorLufs)).toBe(true);
      expect(Number.isFinite(stats.initialGainDb)).toBe(true);
    },
  );

  it("controls quiet-then-loud transient bursts within [-17.5, -14.5] LUFS and <= -1.0 dBTP without NaNs", () => {
    const quietOpen = calibratedSpeech(1.0, -24, 41);
    const loudBurst = calibratedSpeech(0.25, -8, 42);
    // Inject sharp plosive spikes inside the burst to stress the 5 ms look-ahead true-peak limiter.
    loudBurst[Math.round(RATE * 0.05)] = 0.98;
    loudBurst[Math.round(RATE * 0.05) + 1] = -0.98;
    loudBurst[Math.round(RATE * 0.15)] = 0.99;
    const continuation = calibratedSpeech(2.25, -24, 43);

    const combined = new Float32Array(quietOpen.length + loudBurst.length + continuation.length);
    combined.set(quietOpen, 0);
    combined.set(loudBurst, quietOpen.length);
    combined.set(continuation, quietOpen.length + loudBurst.length);

    const { samples, normaliser } = runStream(floatToPcm16(combined), [960, 1920, 2400]);
    const stats = normaliser.stats();
    const peak = truePeakDbtp(samples);
    const measured = measureLoudness(samples, RATE);

    expect(samples.every((s) => Number.isFinite(s))).toBe(true);
    expect(stats.samplesOut).toBe(combined.length);
    expect(peak).toBeLessThanOrEqual(-1.0);
    expect(stats.maxTruePeakDbtp).toBeLessThanOrEqual(-1.0);
    expect(measured.integratedLufs).toBeGreaterThanOrEqual(-17.5);
    expect(measured.integratedLufs).toBeLessThanOrEqual(-14.5);
  });

  it("slews gain down at <= 3 dB/s and holds peaks <= -1.0 dBTP on a sustained quiet-to-loud step", () => {
    const quiet = calibratedSpeech(1.0, -28, 51);
    const loud = calibratedSpeech(2.5, -10, 52);
    loud[Math.round(RATE * 0.05)] = 0.98;
    loud[Math.round(RATE * 0.4)] = -0.99;

    const combined = new Float32Array(quiet.length + loud.length);
    combined.set(quiet, 0);
    combined.set(loud, quiet.length);

    const { samples, normaliser } = runStream(floatToPcm16(combined), [960, 1920, 2400]);
    const stats = normaliser.stats();
    const peak = truePeakDbtp(samples);

    expect(samples.every((s) => Number.isFinite(s))).toBe(true);
    expect(stats.samplesOut).toBe(combined.length);
    expect(peak).toBeLessThanOrEqual(-1.0);
    expect(stats.maxTruePeakDbtp).toBeLessThanOrEqual(-1.0);
    // Anchored high on the -28 LUFS opening, then smoothly slewed down without exceeding 3 dB/s over 2.5 s.
    expect(stats.initialGainDb).toBeGreaterThan(8);
    expect(stats.currentGainDb).toBeLessThan(stats.initialGainDb - 1.5);
    expect(stats.initialGainDb - stats.currentGainDb).toBeLessThanOrEqual(3 * 2.5 + 0.5);
  });

  it("handles odd-byte chunk boundaries identically to aligned chunks", () => {
    const input = calibratedSpeech(1.6, -24, 99);
    const pcm = floatToPcm16(input);

    const aligned = runStream(pcm, [pcm.byteLength]);
    const oddSplit = runStream(pcm, [1, 3, 7, 17, 111, 509, 1023, 5]);

    expect(oddSplit.outPcm.byteLength).toBe(aligned.outPcm.byteLength);
    expect(Array.from(oddSplit.outPcm)).toEqual(Array.from(aligned.outPcm));
    expect(oddSplit.normaliser.stats().samplesIn).toBe(input.length);
    expect(oddSplit.normaliser.stats().samplesOut).toBe(input.length);
  });

  it("skips leading silence when anchoring and does not pump gain during mid-sentence pauses", () => {
    const leadingSilence = new Float32Array(Math.round(RATE * 0.3)); // 300 ms silence
    const phraseA = calibratedSpeech(1.5, -24, 201);
    const midPause = new Float32Array(Math.round(RATE * 1.0)); // 1.0 s pause
    const phraseB = calibratedSpeech(1.5, -24, 202);

    const combined = new Float32Array(leadingSilence.length + phraseA.length + midPause.length + phraseB.length);
    let off = 0;
    for (const seg of [leadingSilence, phraseA, midPause, phraseB]) {
      combined.set(seg, off);
      off += seg.length;
    }

    const normaliser = new StreamingLoudnessNormaliser({ sampleRate: RATE });
    const parts: Uint8Array[] = [];
    const pushSeg = (seg: Float32Array) => {
      const bytes = floatToPcm16(seg);
      for (let pos = 0; pos < bytes.byteLength; pos += 2400) {
        const out = normaliser.push(bytes.subarray(pos, Math.min(bytes.byteLength, pos + 2400)));
        if (out.byteLength > 0) parts.push(out);
      }
    };
    pushSeg(leadingSilence);
    pushSeg(phraseA);
    const gainBeforePause = normaliser.stats().currentGainDb;
    pushSeg(midPause);
    const gainAfterPause = normaliser.stats().currentGainDb;
    pushSeg(phraseB);
    const tail = normaliser.flush();
    if (tail.byteLength > 0) parts.push(tail);

    const samples = pcm16ToFloat(concatBytes(parts));
    const stats = normaliser.stats();
    const measured = measureLoudness(samples, RATE);

    // Anchored on -24 LUFS active speech (not on the leading silence), bounded within [-9, +9] dB.
    expect(stats.anchorLufs).toBeGreaterThan(-27);
    expect(stats.anchorLufs).toBeLessThan(-20);
    expect(stats.initialGainDb).toBeGreaterThan(4);
    expect(stats.initialGainDb).toBeLessThanOrEqual(9);
    // Mid-sentence pause must not pump gain up during the 1.0 s silence.
    expect(Math.abs(gainAfterPause - gainBeforePause)).toBeLessThan(0.5);
    expect(stats.currentGainDb).toBeLessThan(9.5);
    expect(measured.integratedLufs).toBeGreaterThanOrEqual(-17.5);
    expect(measured.integratedLufs).toBeLessThanOrEqual(-14.5);
    expect(measured.truePeakDbtp).toBeLessThanOrEqual(-1.0);
  });

  it("flushes short clips under 160 ms cleanly at target level", () => {
    const shortClip = calibratedSpeech(0.12, -24, 77); // 120 ms < 160 ms cold anchor
    const normaliser = new StreamingLoudnessNormaliser({ sampleRate: RATE });
    const duringPush = normaliser.push(floatToPcm16(shortClip));
    expect(duringPush.byteLength).toBe(0);

    const flushed = normaliser.flush();
    const samples = pcm16ToFloat(flushed);
    const stats = normaliser.stats();
    const measured = measureLoudness(samples, RATE);

    expect(stats.samplesIn).toBe(shortClip.length);
    expect(stats.samplesOut).toBe(shortClip.length);
    expect(samples.length).toBe(shortClip.length);
    expect(samples.every((s) => Number.isFinite(s))).toBe(true);
    expect(measured.integratedLufs).toBeGreaterThanOrEqual(-17.5);
    expect(measured.integratedLufs).toBeLessThanOrEqual(-14.5);
    expect(measured.truePeakDbtp).toBeLessThanOrEqual(-1.0);
  });

  it("anchors cold streams at 160 ms (cutting TTFA) with [-9, +9] dB initial clamp, and emits immediately with initialGainDb prior", () => {
    // 1. Cold stream emits audio after 160 ms (200 ms > 160 ms emits during push, not waiting for 400 ms).
    const clip200ms = calibratedSpeech(0.2, -32, 81);
    const cold = new StreamingLoudnessNormaliser({ sampleRate: RATE });
    const emittedCold = cold.push(floatToPcm16(clip200ms));
    expect(emittedCold.byteLength).toBeGreaterThan(0);
    cold.flush();
    const coldStats = cold.stats();
    expect(coldStats.initialGainDb).toBeLessThanOrEqual(9);
    expect(coldStats.initialGainDb).toBeGreaterThanOrEqual(-9);

    // 2. With initialGainDb prior, even a tiny 40 ms opening chunk emits immediately (0 ms anchor wait).
    const clip40ms = calibratedSpeech(0.04, -24, 82);
    const warm = new StreamingLoudnessNormaliser({ sampleRate: RATE, initialGainDb: 8 });
    const emittedWarm = warm.push(floatToPcm16(clip40ms));
    expect(emittedWarm.byteLength).toBeGreaterThan(0);
    warm.flush();
    expect(warm.stats().initialGainDb).toBe(8);
    expect(warm.stats().maxTruePeakDbtp).toBeLessThanOrEqual(-1.0);
  });

  it("bypasses the 160 ms anchor stall immediately after the 5 ms lookahead when calibrated initialGainDb is provided, clamps to [-9, +9] dB, and converges to -16 ± 1.5 LUFS at <= -1.0 dBTP", () => {
    // 10 ms (240 samples at 24 kHz) exceeds the 5 ms (120 sample) true-peak limiter lookahead
    // but is far below the 160 ms (3840 sample) cold anchor window.
    const opening10ms = calibratedSpeech(0.01, -24, 301);
    const cold = new StreamingLoudnessNormaliser({ sampleRate: RATE });
    expect(cold.push(floatToPcm16(opening10ms)).byteLength).toBe(0);

    const warm = new StreamingLoudnessNormaliser({ sampleRate: RATE, initialGainDb: 8 });
    const firstChunkOut = warm.push(floatToPcm16(opening10ms));
    // Lookahead is 120 samples (+ 2 Catmull-Rom stencil + 1), so 240 samples emits 118 samples (236 bytes) immediately.
    expect(firstChunkOut.byteLength).toBeGreaterThan(0);
    expect(warm.stats().initialGainDb).toBe(8);

    // Out-of-range priors clamp strictly to [-9, +9] dB; non-finite priors fall back to the 160 ms cold anchor.
    const clampedHigh = new StreamingLoudnessNormaliser({ sampleRate: RATE, initialGainDb: 18 });
    expect(clampedHigh.stats().initialGainDb).toBe(9);
    const clampedLow = new StreamingLoudnessNormaliser({ sampleRate: RATE, initialGainDb: -18 });
    expect(clampedLow.stats().initialGainDb).toBe(-9);
    const nanPrior = new StreamingLoudnessNormaliser({ sampleRate: RATE, initialGainDb: Number.NaN });
    expect(nanPrior.push(floatToPcm16(opening10ms)).byteLength).toBe(0);

    // Full utterance starting with a slightly off prior (+3 dB on -23 LUFS speech) converges via ±3 dB/s follower
    // into [-17.5, -14.5] LUFS while holding true peaks at or under -1.0 dBTP.
    const speech = calibratedSpeech(4.0, -23, 302);
    const follower = new StreamingLoudnessNormaliser({ sampleRate: RATE, initialGainDb: 3 });
    const { samples } = runStream(floatToPcm16(speech), [480, 960, 1920], follower);
    const measured = measureLoudness(samples, RATE);
    expect(follower.stats().initialGainDb).toBe(3);
    expect(follower.stats().currentGainDb).toBeGreaterThan(5.5);
    expect(measured.integratedLufs).toBeGreaterThanOrEqual(-17.5);
    expect(measured.integratedLufs).toBeLessThanOrEqual(-14.5);
    expect(measured.truePeakDbtp).toBeLessThanOrEqual(-1.0);
    expect(follower.stats().maxTruePeakDbtp).toBeLessThanOrEqual(-1.0);
  });

  it("bounds memory on prolonged pure silence and never amplifies it", () => {
    const silence = new Float32Array(Math.round(RATE * 2.5)); // 2.5 s > 1.5 s leading-silence safety cap
    const pcm = floatToPcm16(silence);
    const normaliser = new StreamingLoudnessNormaliser({ sampleRate: RATE });

    let emittedDuringPush = 0;
    const parts: Uint8Array[] = [];
    for (let pos = 0; pos < pcm.byteLength; pos += 4800) {
      const out = normaliser.push(pcm.subarray(pos, Math.min(pcm.byteLength, pos + 4800)));
      emittedDuringPush += out.byteLength;
      if (out.byteLength > 0) parts.push(out);
    }
    const tail = normaliser.flush();
    if (tail.byteLength > 0) parts.push(tail);

    const all = pcm16ToFloat(concatBytes(parts));
    const stats = normaliser.stats();

    expect(emittedDuringPush).toBeGreaterThan(0);
    expect(stats.samplesIn).toBe(silence.length);
    expect(stats.samplesOut).toBe(silence.length);
    expect(stats.initialGainDb).toBe(0);
    expect(all.every((s) => s === 0)).toBe(true);
  });

  it("handles empty streams cleanly and rejects pushes after flush", () => {
    const normaliser = new StreamingLoudnessNormaliser({ sampleRate: RATE });
    expect(normaliser.push(new Uint8Array(0)).byteLength).toBe(0);
    expect(normaliser.flush().byteLength).toBe(0);
    expect(normaliser.stats()).toMatchObject({ samplesIn: 0, samplesOut: 0, initialGainDb: 0 });
    expect(() => normaliser.push(new Uint8Array([0, 0]))).toThrow("cannot push after flush");
  });
});
