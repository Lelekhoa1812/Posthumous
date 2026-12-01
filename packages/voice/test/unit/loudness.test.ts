import { describe, expect, it } from "vitest";
import { kWeightHighPass, kWeightShelf, measureLoudness, normaliseLoudness, TARGET_LUFS, TARGET_TRUE_PEAK_DBTP } from "../../src/loudness";

function magAt(filter: { b0: number; b1: number; b2: number; a1: number; a2: number }, freq: number, rate: number): number {
  const w = (2 * Math.PI * freq) / rate;
  const z1r = Math.cos(w);
  const z1i = -Math.sin(w);
  const z2r = Math.cos(2 * w);
  const z2i = -Math.sin(2 * w);
  const nr = filter.b0 + filter.b1 * z1r + filter.b2 * z2r;
  const ni = filter.b1 * z1i + filter.b2 * z2i;
  const dr = 1 + filter.a1 * z1r + filter.a2 * z2r;
  const di = filter.a1 * z1i + filter.a2 * z2i;
  return Math.hypot(nr, ni) / Math.hypot(dr, di);
}

function sine(rate: number, hz: number, seconds: number, amp: number): Float32Array {
  const n = Math.round(rate * seconds);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i += 1) out[i] = amp * Math.sin((2 * Math.PI * hz * i) / rate);
  return out;
}

function pink(n: number, seed: number): Float32Array {
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;
  let state = seed >>> 0;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const white = state / 0x100000000 * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.969 * b2 + white * 0.153852;
    b3 = 0.8665 * b3 + white * 0.3104856;
    b4 = 0.55 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.016898;
    out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
    b6 = white * 0.115926;
  }
  return out;
}

function scaleRms(samples: Float32Array, dbfs: number): Float32Array {
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  const rms = Math.sqrt(sum / samples.length);
  const gain = 10 ** (dbfs / 20) / rms;
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) out[i] = (samples[i] ?? 0) * gain;
  return out;
}

function df2(input: Float32Array, filter: { b0: number; b1: number; b2: number; a1: number; a2: number }): Float32Array {
  const out = new Float32Array(input.length);
  let z1 = 0;
  let z2 = 0;
  for (let i = 0; i < input.length; i += 1) {
    const x = input[i] ?? 0;
    const y = filter.b0 * x + z1;
    z1 = filter.b1 * x - filter.a1 * y + z2;
    z2 = filter.b2 * x - filter.a2 * y;
    out[i] = y;
  }
  return out;
}

describe("loudness meter", () => {
  it("matches published 48 kHz shelf coefficients", () => {
    const shelf = kWeightShelf(48_000);
    expect(shelf.b0).toBeCloseTo(1.53512485958697, 5);
    expect(shelf.b1).toBeCloseTo(-2.69169618940638, 5);
    expect(shelf.b2).toBeCloseTo(1.19839281085285, 5);
    expect(shelf.a1).toBeCloseTo(-1.69065929318241, 5);
    expect(shelf.a2).toBeCloseTo(0.73248077421585, 5);
    const hp = kWeightHighPass(48_000);
    expect(hp.a1).toBeCloseTo(-1.99004745483398, 4);
    expect(hp.a2).toBeCloseTo(0.99007225036621, 4);
  });

  it("measures a sine within 0.5 LU of the filter response", () => {
    const rate = 48_000;
    const hz = 1000;
    const amp = 0.2;
    const samples = sine(rate, hz, 1.2, amp);
    const shelf = kWeightShelf(rate);
    const hp = kWeightHighPass(rate);
    const gain = magAt(shelf, hz, rate) * magAt(hp, hz, rate);
    const meanSquare = (amp * gain) ** 2 / 2;
    const expected = -0.691 + 10 * Math.log10(meanSquare);
    const reading = measureLoudness(samples, rate);
    expect(Math.abs(reading.integratedLufs - expected)).toBeLessThanOrEqual(0.5);
  });

  it("matches an independent pink-noise mean square within 0.5 LU", () => {
    const rate = 48_000;
    const noise = pink(rate * 2, 0x51ed);
    const weighted = df2(df2(noise, kWeightShelf(rate)), kWeightHighPass(rate));
    let sum = 0;
    for (const sample of weighted) sum += sample * sample;
    const expected = -0.691 + 10 * Math.log10(sum / weighted.length);
    const reading = measureLoudness(noise, rate);
    expect(Math.abs(reading.integratedLufs - expected)).toBeLessThanOrEqual(0.5);
  });

  it("lands playback on -16 LUFS and under -1 dBTP", () => {
    const rate = 48_000;
    const noise = scaleRms(pink(rate * 2, 7), -20);
    const out = normaliseLoudness(noise, rate);
    expect(Math.abs(out.after.integratedLufs - TARGET_LUFS)).toBeLessThanOrEqual(0.5);
    expect(out.after.truePeakDbtp).toBeLessThanOrEqual(TARGET_TRUE_PEAK_DBTP + 0.05);
  });
});

describe("stand-in levels from the Borman bench", () => {
  const rate = 48_000;
  const fish = [-14.9, -14.9, -14.9];
  const original = -33.9;

  it("reports before and after for three loud lines and one quiet clip", () => {
    const rows = [...fish.map((db, i) => ({ name: `preview-${i + 1}`, db })), { name: "original", db: original }];
    for (const row of rows) {
      const clip = scaleRms(pink(rate * 2, row.name.length * 97), row.db);
      const out = normaliseLoudness(clip, rate);
      expect(Math.abs(out.after.integratedLufs - TARGET_LUFS)).toBeLessThanOrEqual(0.5);
      expect(out.after.truePeakDbtp).toBeLessThanOrEqual(TARGET_TRUE_PEAK_DBTP + 0.05);
      expect(out.before.integratedLufs).not.toBe(out.after.integratedLufs);
    }
  });
});
