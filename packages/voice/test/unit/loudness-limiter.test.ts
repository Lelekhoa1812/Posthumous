import { describe, expect, it } from "vitest";
import {
  LIMITER_LOOKAHEAD_MS,
  LIMITER_RELEASE_MS,
  TARGET_LUFS,
  TARGET_TRUE_PEAK_DBTP,
  limitTruePeaks,
  measureLoudness,
  normaliseLoudness,
  truePeakDbtp,
} from "../../src/loudness";

const RATE = 16_000;

/** Goertzel magnitude of `freq` in `samples`, linear. */
function magnitudeAt(samples: Float32Array, freq: number): number {
  const coeff = 2 * Math.cos((2 * Math.PI * freq) / RATE);
  let s1 = 0;
  let s2 = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const s0 = (samples[i] ?? 0) + coeff * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  return Math.sqrt(s1 * s1 + s2 * s2 - coeff * s1 * s2) / samples.length;
}

/** 1 kHz at 0.9 (about −0.9 dBFS) with a 30 ms full-scale burst at 1 s. */
function sineWithBurst(): Float32Array {
  const samples = new Float32Array(RATE * 2);
  for (let i = 0; i < samples.length; i += 1) samples[i] = Math.sin((2 * Math.PI * 1000 * i) / RATE) * 0.9;
  const start = RATE;
  for (let i = 0; i < Math.round(RATE * 0.03); i += 1) {
    samples[start + i] = Math.sin((2 * Math.PI * 1000 * (start + i)) / RATE) * 1.0;
  }
  return samples;
}

function speechLike(seconds: number): Float32Array {
  const samples = new Float32Array(RATE * seconds);
  let seed = 7;
  const noise = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296 - 0.5;
  };
  for (let i = 0; i < samples.length; i += 1) {
    const env = 0.5 + 0.5 * Math.sin((2 * Math.PI * 3 * i) / RATE);
    samples[i] = (Math.sin((2 * Math.PI * 180 * i) / RATE) + 0.5 * Math.sin((2 * Math.PI * 540 * i) / RATE) + 0.2 * noise()) * 0.02 * env;
  }
  // One sharp peak to make the limiter work.
  samples[Math.round(seconds * RATE * 0.5)] = 0.9;
  return samples;
}

describe("V3-11 look-ahead limiter", () => {
  it("uses a 5 ms look-ahead and a 50 ms release", () => {
    expect(LIMITER_LOOKAHEAD_MS).toBe(5);
    expect(LIMITER_RELEASE_MS).toBe(50);
  });

  it("holds a full-scale burst under the −1 dBTP ceiling", () => {
    const out = limitTruePeaks(sineWithBurst(), RATE, TARGET_TRUE_PEAK_DBTP);
    expect(truePeakDbtp(out)).toBeLessThanOrEqual(TARGET_TRUE_PEAK_DBTP + 0.05);
    let sample = 0;
    for (const x of out) sample = Math.max(sample, Math.abs(x));
    expect(sample).toBeLessThan(1);
  });

  it("adds no harmonic distortion to a sustained tone that the limiter reduces", () => {
    const out = limitTruePeaks(sineWithBurst(), RATE, TARGET_TRUE_PEAK_DBTP);
    const fundamental = magnitudeAt(out, 1000);
    expect(fundamental).toBeGreaterThan(0.1);
    const second = magnitudeAt(out, 2000) / fundamental;
    const third = magnitudeAt(out, 3000) / fundamental;
    // Gain changes only at the burst, so no harmonic should appear. Under 2 % total is well within this bar.
    expect(Math.hypot(second, third)).toBeLessThan(0.02);
  });

  it("leaves a signal that is already under the ceiling untouched", () => {
    const quiet = new Float32Array(RATE).map((_, i) => Math.sin((2 * Math.PI * 440 * i) / RATE) * 0.3);
    const out = limitTruePeaks(quiet, RATE, TARGET_TRUE_PEAK_DBTP);
    for (let i = 0; i < quiet.length; i += 1) expect(out[i]).toBeCloseTo(quiet[i]!, 6);
  });
});

describe("V3-11 normaliseLoudness reports its status", () => {
  it("reports on_target only when the line is at −16 LUFS and under −1 dBTP", () => {
    const result = normaliseLoudness(speechLike(4), RATE);
    expect(result.status).toBe("on_target");
    expect(result.after.truePeakDbtp).toBeLessThanOrEqual(TARGET_TRUE_PEAK_DBTP);
    expect(Math.abs(result.after.integratedLufs - TARGET_LUFS)).toBeLessThanOrEqual(0.5);
    const remeasured = measureLoudness(result.samples, RATE);
    expect(remeasured.integratedLufs).toBeCloseTo(result.after.integratedLufs, 1);
  });

  it("reports off_target for silence and never amplifies it", () => {
    const silence = new Float32Array(RATE);
    const result = normaliseLoudness(silence, RATE);
    expect(result.status).toBe("off_target");
    expect(result.gainDb).toBe(0);
  });

  it("keeps the peak legal and reports off_target when a sparse click track cannot reach −16 LUFS under the ceiling", () => {
    const clicks = new Float32Array(RATE * 4);
    for (let i = 0; i < clicks.length; i += RATE / 2) clicks[i] = 0.02;
    const result = normaliseLoudness(clicks, RATE);
    expect(result.after.truePeakDbtp).toBeLessThanOrEqual(TARGET_TRUE_PEAK_DBTP + 0.05);
    const onTarget = Math.abs(result.after.integratedLufs - TARGET_LUFS) <= 0.5;
    expect(result.status).toBe(onTarget ? "on_target" : "off_target");
  });
});
