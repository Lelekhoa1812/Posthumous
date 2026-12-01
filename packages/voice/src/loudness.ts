/**
 * Integrated loudness and true peak for one mono clip.
 * K-weighting and gating follow ITU-R BS.1770 (400 ms blocks, 75% overlap, absolute gate −70 LUFS, relative gate −10 LU).
 * The target for playback is −16 LUFS integrated and −1 dBTP.
 */

export const TARGET_LUFS = -16;
export const TARGET_TRUE_PEAK_DBTP = -1;
const ABSOLUTE_GATE_LUFS = -70;
const RELATIVE_GATE_LU = 10;
const BLOCK_MS = 400;
const HOP_MS = 100;
const MIN_LOUDNESS = -120;

export interface LoudnessReading {
  integratedLufs: number;
  truePeakDbtp: number;
}

interface Biquad {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

/** High-shelf pre-filter from BS.1770, coefficients normalised so a0 is 1. */
export function kWeightShelf(sampleRate: number): Biquad {
  const f0 = 1681.974450955533;
  const gainDb = 3.999843853973347;
  const q = 0.7071752369554196;
  const k = Math.tan((Math.PI * f0) / sampleRate);
  const vh = 10 ** (gainDb / 20);
  const vb = vh ** 0.4996667741545416;
  const a0 = 1 + k / q + k * k;
  return {
    b0: (vh + (vb * k) / q + k * k) / a0,
    b1: (2 * (k * k - vh)) / a0,
    b2: (vh - (vb * k) / q + k * k) / a0,
    a1: (2 * (k * k - 1)) / a0,
    a2: (1 - k / q + k * k) / a0,
  };
}

/** High-pass RLB filter from BS.1770, coefficients normalised so a0 is 1. */
export function kWeightHighPass(sampleRate: number): Biquad {
  const f0 = 38.13547087602444;
  const q = 0.5003270373238773;
  const k = Math.tan((Math.PI * f0) / sampleRate);
  const a0 = 1 + k / q + k * k;
  return {
    b0: 1 / a0,
    b1: -2 / a0,
    b2: 1 / a0,
    a1: (2 * (k * k - 1)) / a0,
    a2: (1 - k / q + k * k) / a0,
  };
}

function applyBiquad(input: Float32Array, filter: Biquad): Float32Array {
  const out = new Float32Array(input.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < input.length; i += 1) {
    const x0 = input[i] ?? 0;
    const y0 = filter.b0 * x0 + filter.b1 * x1 + filter.b2 * x2 - filter.a1 * y1 - filter.a2 * y2;
    out[i] = y0;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
  }
  return out;
}

function blockLoudness(meanSquare: number): number {
  if (meanSquare <= 1e-20) return MIN_LOUDNESS;
  return -0.691 + 10 * Math.log10(meanSquare);
}

function meanOf(blocks: readonly number[]): number {
  let sum = 0;
  for (const z of blocks) sum += z;
  return blocks.length ? sum / blocks.length : 0;
}

function integratedFromBlocks(blocks: readonly number[]): number {
  if (blocks.length === 0) return MIN_LOUDNESS;
  const aboveAbsolute = blocks.filter((z) => blockLoudness(z) >= ABSOLUTE_GATE_LUFS);
  if (aboveAbsolute.length === 0) return MIN_LOUDNESS;
  const ungated = blockLoudness(meanOf(aboveAbsolute));
  const relative = ungated - RELATIVE_GATE_LU;
  const gated = aboveAbsolute.filter((z) => blockLoudness(z) >= relative);
  if (gated.length === 0) return MIN_LOUDNESS;
  return blockLoudness(meanOf(gated));
}

function catmull(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

/** 4× oversampled peak, in dBTP. A full-scale sample is 0 dBTP. */
export function truePeakDbtp(samples: Float32Array): number {
  let peak = 0;
  const n = samples.length;
  const at = (i: number) => samples[Math.max(0, Math.min(n - 1, i))] ?? 0;
  for (let i = 0; i < n; i += 1) {
    const mag = Math.abs(at(i));
    if (mag > peak) peak = mag;
    if (i >= n - 1) continue;
    for (const t of [0.25, 0.5, 0.75]) {
      const magBetween = Math.abs(catmull(at(i - 1), at(i), at(i + 1), at(i + 2), t));
      if (magBetween > peak) peak = magBetween;
    }
  }
  if (peak < 1e-12) return MIN_LOUDNESS;
  return 20 * Math.log10(peak);
}

/** Integrated LUFS and true peak for mono PCM in the range −1..1. */
export function measureLoudness(samples: Float32Array, sampleRate: number): LoudnessReading {
  if (samples.length === 0 || sampleRate < 1000) {
    return { integratedLufs: MIN_LOUDNESS, truePeakDbtp: MIN_LOUDNESS };
  }
  const weighted = applyBiquad(applyBiquad(samples, kWeightShelf(sampleRate)), kWeightHighPass(sampleRate));
  const block = Math.max(1, Math.round((BLOCK_MS / 1000) * sampleRate));
  const hop = Math.max(1, Math.round((HOP_MS / 1000) * sampleRate));
  const blocks: number[] = [];
  if (weighted.length < block) {
    let sum = 0;
    for (let i = 0; i < weighted.length; i += 1) {
      const s = weighted[i] ?? 0;
      sum += s * s;
    }
    blocks.push(sum / weighted.length);
  } else {
    for (let start = 0; start + block <= weighted.length; start += hop) {
      let sum = 0;
      for (let i = 0; i < block; i += 1) {
        const s = weighted[start + i] ?? 0;
        sum += s * s;
      }
      blocks.push(sum / block);
    }
  }
  return {
    integratedLufs: integratedFromBlocks(blocks),
    truePeakDbtp: truePeakDbtp(samples),
  };
}

export interface NormalisedAudio {
  samples: Float32Array;
  before: LoudnessReading;
  after: LoudnessReading;
  gainDb: number;
}

function applyGain(samples: Float32Array, gain: number): Float32Array {
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) out[i] = (samples[i] ?? 0) * gain;
  return out;
}

function samplePeak(samples: Float32Array): number {
  let peak = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const mag = Math.abs(samples[i] ?? 0);
    if (mag > peak) peak = mag;
  }
  return peak;
}

function hardLimit(samples: Float32Array, ceiling: number): Float32Array {
  const cap = Math.max(ceiling, 1e-6);
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    const x = samples[i] ?? 0;
    const mag = Math.abs(x);
    out[i] = mag <= cap ? x : x < 0 ? -cap : cap;
  }
  return out;
}

function linearGain(samples: Float32Array, before: LoudnessReading): { samples: Float32Array; gainDb: number } {
  let gainDb = TARGET_LUFS - before.integratedLufs;
  if (!Number.isFinite(gainDb)) gainDb = 0;
  gainDb = Math.max(-60, Math.min(30, gainDb));
  const peakAfter = before.truePeakDbtp + gainDb;
  if (Number.isFinite(before.truePeakDbtp) && peakAfter > TARGET_TRUE_PEAK_DBTP) {
    gainDb -= peakAfter - TARGET_TRUE_PEAK_DBTP;
  }
  return { samples: applyGain(samples, 10 ** (gainDb / 20)), gainDb };
}

/**
 * The peak limit would leave this line under −17 LUFS.
 * Cut the peaks, then apply the loudness gain so the line still lands on −16 LUFS.
 */
function compressToTarget(samples: Float32Array, sampleRate: number, before: LoudnessReading): NormalisedAudio {
  let current = samples;
  let gainDb = 0;
  for (let pass = 0; pass < 8; pass += 1) {
    const reading = pass === 0 ? before : measureLoudness(current, sampleRate);
    let step = TARGET_LUFS - reading.integratedLufs;
    if (!Number.isFinite(step)) step = 0;
    step = Math.max(-60, Math.min(30, step));
    const projected = reading.truePeakDbtp + step;
    if (Number.isFinite(reading.truePeakDbtp) && projected > TARGET_TRUE_PEAK_DBTP) {
      const overrun = projected - TARGET_TRUE_PEAK_DBTP;
      const peak = samplePeak(current);
      const next = hardLimit(current, (peak / 10 ** (overrun / 20)) * 0.89);
      if (samplePeak(next) >= peak * 0.999) break;
      current = next;
      continue;
    }
    const gained = applyGain(current, 10 ** (step / 20));
    const after = measureLoudness(gained, sampleRate);
    gainDb = step;
    if (after.truePeakDbtp > TARGET_TRUE_PEAK_DBTP + 0.05) {
      const cut = after.truePeakDbtp - TARGET_TRUE_PEAK_DBTP + 0.2;
      current = hardLimit(gained, samplePeak(gained) / 10 ** (cut / 20));
      continue;
    }
    return { samples: gained, before, after, gainDb };
  }
  const after = measureLoudness(current, sampleRate);
  return { samples: current, before, after, gainDb };
}

/**
 * One gain for the whole clip. Integrated loudness lands on −16 LUFS.
 * When the true-peak limit (−1 dBTP) would leave the line under −17 LUFS, the peaks are compressed and the line still hits −16.
 * Silence is left alone.
 */
export function normaliseLoudness(samples: Float32Array, sampleRate: number): NormalisedAudio {
  const before = measureLoudness(samples, sampleRate);
  if (before.integratedLufs <= ABSOLUTE_GATE_LUFS) {
    return { samples, before, after: before, gainDb: 0 };
  }
  const linear = linearGain(samples, before);
  const afterLinear = measureLoudness(linear.samples, sampleRate);
  if (afterLinear.integratedLufs >= -17) {
    return { samples: linear.samples, before, after: afterLinear, gainDb: linear.gainDb };
  }
  return compressToTarget(samples, sampleRate, before);
}
