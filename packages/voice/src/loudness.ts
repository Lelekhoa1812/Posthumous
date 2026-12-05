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

export interface Biquad {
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

/** Catmull-Rom cubic interpolation at fractional offset `t` in `[0, 1]` between `p1` and `p2`. */
export function catmull(p0: number, p1: number, p2: number, p3: number, t: number): number {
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

export type LoudnessStatus = "on_target" | "off_target";

export interface NormalisedAudio {
  samples: Float32Array;
  before: LoudnessReading;
  after: LoudnessReading;
  gainDb: number;
  /**
   * on_target: integrated loudness within 0.5 LU of −16 and true peak at or under −1 dBTP.
   * off_target: the result is reported as it is. It is not forced to the target.
   */
  status: LoudnessStatus;
}

/** Look-ahead of the peak limiter. */
export const LIMITER_LOOKAHEAD_MS = 5;
/** Time for the limiter gain to recover to unity after a peak. */
export const LIMITER_RELEASE_MS = 50;
/** Margin under the −1 dBTP ceiling used while limiting. The 4× check decides the final result. */
const CEILING_MARGIN_DB = 0.05;
const LOUDNESS_TOLERANCE_LU = 0.5;
const MAX_GAIN_STEP_DB = 3;

function clampGain(gainDb: number): number {
  if (!Number.isFinite(gainDb)) return 0;
  return Math.max(-60, Math.min(30, gainDb));
}

function samplePeak(samples: Float32Array): number {
  let peak = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const mag = Math.abs(samples[i] ?? 0);
    if (mag > peak) peak = mag;
  }
  return peak;
}

/** For each sample, the largest 4× oversampled magnitude in the segments either side of it. */
function localTruePeaks(samples: Float32Array): Float32Array {
  const n = samples.length;
  const at = (i: number) => samples[Math.max(0, Math.min(n - 1, i))] ?? 0;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    let peak = Math.abs(at(i));
    for (const k of [-1, 0]) {
      for (const t of [0.25, 0.5, 0.75]) {
        const m = Math.abs(catmull(at(i + k - 1), at(i + k), at(i + k + 1), at(i + k + 2), t));
        if (m > peak) peak = m;
      }
    }
    out[i] = peak;
  }
  return out;
}

/**
 * Look-ahead peak limiter to a true-peak ceiling in dBTP.
 * Attack: each sample takes the lowest required gain in the next LIMITER_LOOKAHEAD_MS, so the gain is down before a peak.
 * Release: the gain rises towards unity over LIMITER_RELEASE_MS and never rises past the attack target.
 * The 4× check in `compressToTarget` verifies the result; inter-sample overshoot at segment edges is caught there.
 */
export function limitTruePeaks(samples: Float32Array, sampleRate: number, ceilingDbtp: number): Float32Array {
  const ceiling = 10 ** (ceilingDbtp / 20);
  const n = samples.length;
  const peaks = localTruePeaks(samples);
  const lookahead = Math.max(1, Math.round((LIMITER_LOOKAHEAD_MS / 1000) * sampleRate));
  const target = new Float32Array(n).fill(1);
  for (let j = 0; j < n; j += 1) {
    const p = peaks[j] ?? 0;
    if (p <= ceiling) continue;
    const required = ceiling / p;
    for (let i = Math.max(0, j - lookahead); i <= j; i += 1) {
      if (required < (target[i] ?? 1)) target[i] = required;
    }
  }
  const releaseCoef = 1 - Math.exp(-1 / Math.max(1, (LIMITER_RELEASE_MS / 1000) * sampleRate));
  const out = new Float32Array(n);
  let gain = 1;
  for (let i = 0; i < n; i += 1) {
    const t = target[i] ?? 1;
    gain = t < gain ? t : gain + (t - gain) * releaseCoef;
    out[i] = (samples[i] ?? 0) * gain;
  }
  return out;
}

function applyGain(samples: Float32Array, gain: number): Float32Array {
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) out[i] = (samples[i] ?? 0) * gain;
  return out;
}

function linearGain(samples: Float32Array, before: LoudnessReading): { samples: Float32Array; gainDb: number } {
  let gainDb = clampGain(TARGET_LUFS - before.integratedLufs);
  const peakAfter = before.truePeakDbtp + gainDb;
  if (Number.isFinite(before.truePeakDbtp) && peakAfter > TARGET_TRUE_PEAK_DBTP) {
    gainDb -= peakAfter - TARGET_TRUE_PEAK_DBTP;
  }
  return { samples: applyGain(samples, 10 ** (gainDb / 20)), gainDb };
}

/**
 * The linear gain would leave the line under −17 LUFS at the −1 dBTP ceiling.
 * Apply gain, limit the peaks, verify with the 4× measure, and raise the gain by the shortfall while it is short.
 * The result states its status. A line that cannot reach −16 within the ceiling is `off_target`, not forced.
 */
function compressToTarget(samples: Float32Array, sampleRate: number, before: LoudnessReading): NormalisedAudio {
  const ceilingDbtp = TARGET_TRUE_PEAK_DBTP - CEILING_MARGIN_DB;
  let gainDb = clampGain(TARGET_LUFS - before.integratedLufs);
  let last: { samples: Float32Array; after: LoudnessReading; gainDb: number } | null = null;
  for (let pass = 0; pass < 6; pass += 1) {
    const gained = applyGain(samples, 10 ** (gainDb / 20));
    let ceilingNow = ceilingDbtp;
    let limited = limitTruePeaks(gained, sampleRate, ceilingNow);
    for (let retry = 0; retry < 3; retry += 1) {
      const peak = measureLoudness(limited, sampleRate).truePeakDbtp;
      if (!(peak > TARGET_TRUE_PEAK_DBTP)) break;
      ceilingNow -= peak - ceilingDbtp + 0.01;
      limited = limitTruePeaks(gained, sampleRate, ceilingNow);
    }
    const after = measureLoudness(limited, sampleRate);
    last = { samples: limited, after, gainDb };
    const legal = after.truePeakDbtp <= TARGET_TRUE_PEAK_DBTP;
    if (legal && Math.abs(after.integratedLufs - TARGET_LUFS) <= LOUDNESS_TOLERANCE_LU) {
      return { samples: limited, before, after, gainDb, status: "on_target" };
    }
    const shortfall = TARGET_LUFS - after.integratedLufs;
    if (!Number.isFinite(shortfall) || Math.abs(shortfall) <= LOUDNESS_TOLERANCE_LU) break;
    gainDb = clampGain(gainDb + Math.max(-MAX_GAIN_STEP_DB, Math.min(MAX_GAIN_STEP_DB, shortfall)));
  }
  const final = last ?? { samples, after: before, gainDb: 0 };
  return { samples: final.samples, before, after: final.after, gainDb: final.gainDb, status: "off_target" };
}

/**
 * One gain for the whole clip, aiming at −16 LUFS integrated, with true peaks held at or under −1 dBTP.
 * When the linear gain would leave the line under −17 LUFS, the peaks are limited and the line is re-checked.
 * Silence is left alone and reported as on_target at its own level only when it is already at target; otherwise off_target.
 */
export function normaliseLoudness(samples: Float32Array, sampleRate: number): NormalisedAudio {
  const before = measureLoudness(samples, sampleRate);
  if (before.integratedLufs <= ABSOLUTE_GATE_LUFS) {
    return { samples, before, after: before, gainDb: 0, status: "off_target" };
  }
  const linear = linearGain(samples, before);
  const afterLinear = measureLoudness(linear.samples, sampleRate);
  if (afterLinear.integratedLufs >= -17) {
    const onTarget =
      afterLinear.truePeakDbtp <= TARGET_TRUE_PEAK_DBTP && Math.abs(afterLinear.integratedLufs - TARGET_LUFS) <= LOUDNESS_TOLERANCE_LU;
    return { samples: linear.samples, before, after: afterLinear, gainDb: linear.gainDb, status: onTarget ? "on_target" : "off_target" };
  }
  return compressToTarget(samples, sampleRate, before);
}
