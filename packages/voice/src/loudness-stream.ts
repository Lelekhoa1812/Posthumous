import {
  LIMITER_LOOKAHEAD_MS,
  LIMITER_RELEASE_MS,
  TARGET_LUFS,
  catmull,
  kWeightHighPass,
  kWeightShelf,
  type Biquad,
} from "./loudness";

/**
 * Causal ITU-R BS.1770 streaming loudness normaliser with a 5 ms look-ahead 4× true-peak limiter.
 *
 * Designed for raw 16-bit signed little-endian mono PCM chunks streamed from TTS (default 24 kHz):
 * 1. If an `initialGainDb` prior is provided (e.g. cached per voice replica), anchors immediately with 0 ms
 *    cold buffer. Otherwise buffers the opening 160 ms of active speech (skipping leading silence below −55 dBFS,
 *    bounded by a safety cap), measures initial loudness L0, and anchors g0 = clamp(targetLufs − L0, −9 dB, +9 dB)
 *    before sample 0.
 * 2. Updates a gated 3.0 s short-term K-weighted energy ring buffer every 100 ms hop (ignoring blocks below −45 LUFS
 *    or below L̄ − 10 LU so pauses and breaths never pump), slewing gain smoothly at max ±3 dB/s (0.3 dB / 100 ms).
 * 3. Applies a causal 5 ms look-ahead 4× Catmull-Rom true-peak limiter (smooth attack ramp, 50 ms exponential release,
 *    ceiling −1.05 dBTP) so inter-sample peaks stay legally at or under −1.0 dBTP.
 * 4. Preserves odd-byte chunk boundaries across `push()` calls.
 *
 * Invariant 7: `stats()` exposes numeric metrics only — never audio samples, text or identifiers.
 */

export const STREAM_DEFAULT_SAMPLE_RATE = 24_000;
export const STREAM_DEFAULT_TRUE_PEAK_CEILING_DBTP = -1.05;
export const STREAM_MIN_GAIN_DB = -12;
export const STREAM_MAX_GAIN_DB = 18;
export const STREAM_INITIAL_MIN_GAIN_DB = -9;
export const STREAM_INITIAL_MAX_GAIN_DB = 9;
export const STREAM_ANCHOR_MS = 160;
export const STREAM_MAX_SLEW_DB_PER_SEC = 3;

const HOP_MS = 100;
const SUB_BLOCKS_PER_BLOCK = 4; // 4 × 100 ms = 400 ms
const SHORT_TERM_BLOCKS = 30; // 30 × 100 ms = 3.0 s
const LEADING_SILENCE_LINEAR = 10 ** (-55 / 20);
const SPEECH_ABSOLUTE_GATE_LUFS = -45;
const BS1770_ABSOLUTE_GATE_LUFS = -70;
const RELATIVE_GATE_LU = 10;
const MIN_LOUDNESS = -120;
const DEFAULT_MAX_LEADING_SILENCE_MS = 1_500;

export interface StreamingLoudnessOptions {
  targetLufs?: number;
  truePeakCeilingDbtp?: number;
  sampleRate?: number;
  minGainDb?: number;
  maxGainDb?: number;
  /**
   * Optional calibrated prior gain (dB, finite, clamped to [-9, +9] dB) measured for this voice replica;
   * bypasses the 160 ms cold anchor buffer (0 ms anchor stall) and emits normalised PCM right after the 5 ms limiter look-ahead.
   */
  initialGainDb?: number;
  maxSlewDbPerSec?: number;
  /** Maximum leading silence buffered before emitting silence at unity gain (ms). Defaults to 1500. */
  maxLeadingSilenceMs?: number;
}

export interface StreamingLoudnessStats {
  samplesIn: number;
  samplesOut: number;
  anchorLufs: number;
  initialGainDb: number;
  currentGainDb: number;
  maxTruePeakDbtp: number;
}

interface BiquadState {
  coef: Biquad;
  x1: number;
  x2: number;
  y1: number;
  y2: number;
}

function createBiquadState(coef: Biquad): BiquadState {
  return { coef, x1: 0, x2: 0, y1: 0, y2: 0 };
}

function stepBiquad(state: BiquadState, x0: number): number {
  const { b0, b1, b2, a1, a2 } = state.coef;
  const y0 = b0 * x0 + b1 * state.x1 + b2 * state.x2 - a1 * state.y1 - a2 * state.y2;
  state.x2 = state.x1;
  state.x1 = x0;
  state.y2 = state.y1;
  state.y1 = y0;
  return y0;
}

function blockLoudness(meanSquare: number): number {
  if (!Number.isFinite(meanSquare) || meanSquare <= 1e-20) return MIN_LOUDNESS;
  return -0.691 + 10 * Math.log10(meanSquare);
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(min, Math.min(max, value));
}

function encodeInt16Le(samples: readonly number[]): Uint8Array {
  if (samples.length === 0) return new Uint8Array(0);
  const out = new Uint8Array(samples.length * 2);
  const view = new DataView(out.buffer);
  for (let i = 0; i < samples.length; i += 1) {
    const raw = samples[i] ?? 0;
    const finite = Number.isFinite(raw) ? raw : 0;
    const clamped = Math.max(-1, Math.min(1, finite));
    const int16 = Math.max(-32768, Math.min(32767, Math.round(clamped * 32767)));
    view.setInt16(i * 2, int16, true);
  }
  return out;
}

export class StreamingLoudnessNormaliser {
  readonly targetLufs: number;
  readonly truePeakCeilingDbtp: number;
  readonly sampleRate: number;
  private readonly minGainDb: number;
  private readonly maxGainDb: number;
  private readonly initialMinGainDb: number;
  private readonly initialMaxGainDb: number;
  private readonly maxSlewPerSampleDb: number;
  private readonly blockSamples: number;
  private readonly anchorTargetSamples: number;
  private readonly hopSamples: number;
  private readonly maxLeadingSilenceSamples: number;

  // Stateful K-weighting cascade (shelf -> high-pass).
  private readonly shelf: BiquadState;
  private readonly hp: BiquadState;

  // Odd-byte carry across arbitrary Int16 LE chunk boundaries.
  private carryByte: number | null = null;

  // Opening 160 ms active speech anchor state (bypassed when `initialGainDb` prior is given).
  private anchored = false;
  private speechStarted = false;
  private activeStartIndex = 0;
  private anchorSamples: number[] = [];
  private anchorWeightedSq: number[] = [];

  // Sliding 100 ms hop + 3.0 s gated short-term energy follower state.
  private readonly subEnergies = new Float64Array(SUB_BLOCKS_PER_BLOCK);
  private subIndex = 0;
  private subFilled = 0;
  private hopEnergySum = 0;
  private hopCount = 0;
  private readonly shortTermRing = new Float64Array(SHORT_TERM_BLOCKS);
  private shortTermPos = 0;
  private shortTermCount = 0;

  // Gain state (dB).
  private anchorLufs = MIN_LOUDNESS;
  private initialGainDb = 0;
  private currentGainDb = 0;
  private targetGainDb = 0;

  // Causal 5 ms look-ahead true-peak limiter state.
  private readonly ceilingLinear: number;
  private readonly lookahead: number;
  private readonly cap: number;
  private readonly ringSamples: Float64Array;
  private readonly ringReq: Float64Array;
  private writeIdx = 0;
  private emitIdx = 0;
  private dequeIdx: number[] = [];
  private dequeVal: number[] = [];
  private dequeHead = 0;
  private readonly releaseCoef: number;
  private envGain = 1;
  private readonly smoothWin: number;
  private readonly smoothBuf: Float64Array;
  private smoothPos = 0;
  private smoothSum: number;

  // Output 4× Catmull-Rom true-peak tracker for numeric stats().
  private outCount = 0;
  private outPrev2 = 0;
  private outPrev1 = 0;
  private outCurr = 0;
  private maxTruePeakLinear = 0;

  // Sample counters.
  private samplesIn = 0;
  private samplesOut = 0;
  private flushed = false;

  constructor(options: StreamingLoudnessOptions = {}) {
    this.targetLufs = options.targetLufs ?? TARGET_LUFS;
    this.truePeakCeilingDbtp = options.truePeakCeilingDbtp ?? STREAM_DEFAULT_TRUE_PEAK_CEILING_DBTP;
    this.sampleRate = options.sampleRate ?? STREAM_DEFAULT_SAMPLE_RATE;
    if (!Number.isFinite(this.sampleRate) || this.sampleRate < 1_000 || this.sampleRate > 192_000) {
      throw new RangeError("loudness-stream: sampleRate must be between 1000 and 192000 Hz");
    }
    this.minGainDb = options.minGainDb ?? STREAM_MIN_GAIN_DB;
    this.maxGainDb = options.maxGainDb ?? STREAM_MAX_GAIN_DB;
    this.initialMinGainDb = Math.max(this.minGainDb, STREAM_INITIAL_MIN_GAIN_DB);
    this.initialMaxGainDb = Math.min(this.maxGainDb, STREAM_INITIAL_MAX_GAIN_DB);
    const maxSlewDbPerSec = options.maxSlewDbPerSec ?? STREAM_MAX_SLEW_DB_PER_SEC;
    this.maxSlewPerSampleDb = Math.max(0, maxSlewDbPerSec) / this.sampleRate;

    this.hopSamples = Math.max(1, Math.round((HOP_MS / 1000) * this.sampleRate));
    this.blockSamples = this.hopSamples * SUB_BLOCKS_PER_BLOCK;
    this.anchorTargetSamples = Math.max(1, Math.round((STREAM_ANCHOR_MS / 1000) * this.sampleRate));
    const maxSilenceMs = options.maxLeadingSilenceMs ?? DEFAULT_MAX_LEADING_SILENCE_MS;
    this.maxLeadingSilenceSamples = Math.max(this.blockSamples, Math.round((maxSilenceMs / 1000) * this.sampleRate));

    if (options.initialGainDb !== undefined && Number.isFinite(options.initialGainDb)) {
      const g0 = clamp(options.initialGainDb, this.initialMinGainDb, this.initialMaxGainDb);
      this.anchored = true;
      this.initialGainDb = g0;
      this.currentGainDb = g0;
      this.targetGainDb = g0;
      this.anchorLufs = this.targetLufs - g0;
    }

    this.shelf = createBiquadState(kWeightShelf(this.sampleRate));
    this.hp = createBiquadState(kWeightHighPass(this.sampleRate));

    this.ceilingLinear = 10 ** (this.truePeakCeilingDbtp / 20);
    this.lookahead = Math.max(4, Math.round((LIMITER_LOOKAHEAD_MS / 1000) * this.sampleRate));
    this.cap = this.lookahead + 4;
    this.ringSamples = new Float64Array(this.cap);
    this.ringReq = new Float64Array(this.cap).fill(1);
    this.releaseCoef = 1 - Math.exp(-1 / Math.max(1, (LIMITER_RELEASE_MS / 1000) * this.sampleRate));
    // Smooth attack ramp spans half the look-ahead window, guaranteeing the gain is fully down
    // across the 4-sample Catmull-Rom stencil around every peak without step-discontinuity ringing.
    this.smoothWin = Math.max(1, Math.min(Math.floor(this.lookahead / 2), this.lookahead - 3));
    this.smoothBuf = new Float64Array(this.smoothWin).fill(1);
    this.smoothSum = this.smoothWin;
  }

  /** Processes an incoming chunk of raw 16-bit signed LE mono PCM bytes and returns normalised PCM bytes. */
  push(pcmBytes: Uint8Array): Uint8Array {
    if (this.flushed) {
      throw new Error("loudness-stream: cannot push after flush");
    }
    if (pcmBytes.byteLength === 0) return new Uint8Array(0);

    const outSamples: number[] = [];
    let offset = 0;

    // Resolve any trailing odd byte carried over from the previous chunk.
    if (this.carryByte !== null) {
      const low = this.carryByte;
      const high = pcmBytes[0] ?? 0;
      this.carryByte = null;
      offset = 1;
      const u16 = low | (high << 8);
      const s16 = u16 >= 0x8000 ? u16 - 0x10000 : u16;
      this.ingestSample(s16 / 32768, outSamples);
    }

    const remaining = pcmBytes.byteLength - offset;
    const sampleCount = Math.floor(remaining / 2);
    for (let i = 0; i < sampleCount; i += 1) {
      const b0 = pcmBytes[offset + i * 2] ?? 0;
      const b1 = pcmBytes[offset + i * 2 + 1] ?? 0;
      const u16 = b0 | (b1 << 8);
      const s16 = u16 >= 0x8000 ? u16 - 0x10000 : u16;
      this.ingestSample(s16 / 32768, outSamples);
    }

    if (remaining % 2 === 1) {
      this.carryByte = pcmBytes[pcmBytes.byteLength - 1] ?? 0;
    }

    return encodeInt16Le(outSamples);
  }

  /** Flushes any buffered opening block (clips < 400 ms or pure silence) and drains the 5 ms limiter look-ahead. */
  flush(): Uint8Array {
    if (this.flushed) return new Uint8Array(0);
    this.flushed = true;
    // Discard any dangling single odd byte that cannot form an Int16 sample.
    this.carryByte = null;

    const outSamples: number[] = [];

    if (!this.anchored && this.anchorSamples.length > 0) {
      const start = this.speechStarted ? this.activeStartIndex : 0;
      const count = this.anchorSamples.length - start;
      let sumSq = 0;
      for (let i = start; i < this.anchorSamples.length; i += 1) {
        sumSq += this.anchorWeightedSq[i] ?? 0;
      }
      const meanSq = count > 0 ? sumSq / count : 0;
      const l0 = blockLoudness(meanSq);
      const g0 = l0 <= BS1770_ABSOLUTE_GATE_LUFS ? 0 : clamp(this.targetLufs - l0, this.initialMinGainDb, this.initialMaxGainDb);
      this.anchorLufs = l0;
      this.initialGainDb = g0;
      this.currentGainDb = g0;
      this.targetGainDb = g0;
      this.anchored = true;

      const gainLinear = 10 ** (g0 / 20);
      for (let i = 0; i < this.anchorSamples.length; i += 1) {
        this.limiterPush((this.anchorSamples[i] ?? 0) * gainLinear, outSamples);
      }
      this.anchorSamples = [];
      this.anchorWeightedSq = [];
    }

    this.limiterFlush(outSamples);
    this.finalisePeakTracker();
    return encodeInt16Le(outSamples);
  }

  /** Numeric-only processing summary (safe for telemetry; never contains subject content). */
  stats(): StreamingLoudnessStats {
    const peakDbtp = this.maxTruePeakLinear < 1e-12 ? MIN_LOUDNESS : 20 * Math.log10(this.maxTruePeakLinear);
    return {
      samplesIn: this.samplesIn,
      samplesOut: this.samplesOut,
      anchorLufs: this.anchorLufs,
      initialGainDb: this.initialGainDb,
      currentGainDb: this.currentGainDb,
      maxTruePeakDbtp: peakDbtp,
    };
  }

  private ingestSample(raw: number, outSamples: number[]): void {
    const x = Number.isFinite(raw) ? raw : 0;
    this.samplesIn += 1;
    const weighted = stepBiquad(this.hp, stepBiquad(this.shelf, x));
    const weightedSq = weighted * weighted;

    if (!this.anchored) {
      if (!this.speechStarted && Math.abs(x) >= LEADING_SILENCE_LINEAR) {
        this.speechStarted = true;
        this.activeStartIndex = this.anchorSamples.length;
      }
      this.anchorSamples.push(x);
      this.anchorWeightedSq.push(weightedSq);

      // Bound memory on streams with prolonged leading silence by emitting excess silent hops at 0 dB.
      if (!this.speechStarted && this.anchorSamples.length >= this.maxLeadingSilenceSamples) {
        const drain = this.hopSamples;
        for (let i = 0; i < drain; i += 1) {
          this.limiterPush(this.anchorSamples[i] ?? 0, outSamples);
        }
        this.anchorSamples.splice(0, drain);
        this.anchorWeightedSq.splice(0, drain);
        return;
      }

      if (this.speechStarted && this.anchorSamples.length - this.activeStartIndex >= this.anchorTargetSamples) {
        this.anchorOpeningBlock(outSamples);
      }
      return;
    }

    // Post-anchor steady state: slew gain smoothly per sample and feed the streaming look-ahead limiter.
    const diff = this.targetGainDb - this.currentGainDb;
    if (diff > this.maxSlewPerSampleDb) {
      this.currentGainDb += this.maxSlewPerSampleDb;
    } else if (diff < -this.maxSlewPerSampleDb) {
      this.currentGainDb -= this.maxSlewPerSampleDb;
    } else {
      this.currentGainDb = this.targetGainDb;
    }

    const gainLinear = 10 ** (this.currentGainDb / 20);
    this.limiterPush(x * gainLinear, outSamples);

    this.hopEnergySum += weightedSq;
    this.hopCount += 1;
    if (this.hopCount >= this.hopSamples) {
      this.completeHop(this.hopEnergySum / this.hopCount);
      this.hopEnergySum = 0;
      this.hopCount = 0;
    }
  }

  private anchorOpeningBlock(outSamples: number[]): void {
    const start = this.activeStartIndex;
    const count = Math.max(1, this.anchorSamples.length - start);
    let totalSq = 0;
    for (let i = start; i < this.anchorSamples.length; i += 1) {
      totalSq += this.anchorWeightedSq[i] ?? 0;
    }
    const meanSq = totalSq / count;
    for (let q = 0; q < SUB_BLOCKS_PER_BLOCK; q += 1) {
      this.subEnergies[q] = meanSq;
    }
    this.subIndex = 0;
    this.subFilled = SUB_BLOCKS_PER_BLOCK;

    const l0 = blockLoudness(meanSq);
    const g0 = l0 <= BS1770_ABSOLUTE_GATE_LUFS ? 0 : clamp(this.targetLufs - l0, this.initialMinGainDb, this.initialMaxGainDb);

    this.anchorLufs = l0;
    this.initialGainDb = g0;
    this.currentGainDb = g0;
    this.targetGainDb = g0;
    this.anchored = true;

    // Seed the 3.0 s short-term ring buffer with the opening 160 ms active speech block.
    this.shortTermRing[0] = meanSq;
    this.shortTermPos = 1 % SHORT_TERM_BLOCKS;
    this.shortTermCount = 1;

    const gainLinear = 10 ** (g0 / 20);
    for (let i = 0; i < this.anchorSamples.length; i += 1) {
      this.limiterPush((this.anchorSamples[i] ?? 0) * gainLinear, outSamples);
    }
    this.anchorSamples = [];
    this.anchorWeightedSq = [];
  }

  private completeHop(subMeanSq: number): void {
    this.subEnergies[this.subIndex] = subMeanSq;
    this.subIndex = (this.subIndex + 1) % SUB_BLOCKS_PER_BLOCK;
    if (this.subFilled < SUB_BLOCKS_PER_BLOCK) this.subFilled += 1;

    let subSum = 0;
    for (let i = 0; i < this.subFilled; i += 1) {
      subSum += this.subEnergies[i] ?? 0;
    }
    const blockMeanSq = subSum / this.subFilled;

    this.shortTermRing[this.shortTermPos] = blockMeanSq;
    this.shortTermPos = (this.shortTermPos + 1) % SHORT_TERM_BLOCKS;
    if (this.shortTermCount < SHORT_TERM_BLOCKS) this.shortTermCount += 1;

    // Gated 3.0 s short-term loudness: ignore blocks below −45 LUFS (absolute speech gate)
    // and below L̄ − 10 LU (relative gate) so pauses and breaths never pump gain up.
    let absSum = 0;
    let absCount = 0;
    for (let i = 0; i < this.shortTermCount; i += 1) {
      const z = this.shortTermRing[i] ?? 0;
      if (blockLoudness(z) >= SPEECH_ABSOLUTE_GATE_LUFS) {
        absSum += z;
        absCount += 1;
      }
    }
    if (absCount === 0) return;

    const ungatedLufs = blockLoudness(absSum / absCount);
    const relativeFloor = ungatedLufs - RELATIVE_GATE_LU;
    let gatedSum = 0;
    let gatedCount = 0;
    for (let i = 0; i < this.shortTermCount; i += 1) {
      const z = this.shortTermRing[i] ?? 0;
      const lz = blockLoudness(z);
      if (lz >= SPEECH_ABSOLUTE_GATE_LUFS && lz >= relativeFloor) {
        gatedSum += z;
        gatedCount += 1;
      }
    }
    if (gatedCount === 0) return;

    const shortTermLufs = blockLoudness(gatedSum / gatedCount);
    this.targetGainDb = clamp(this.targetLufs - shortTermLufs, this.minGainDb, this.maxGainDb);
  }

  private segmentPeak(p0: number, p1: number, p2: number, p3: number): number {
    let peak = 0;
    for (const t of [0.25, 0.5, 0.75]) {
      const m = Math.abs(catmull(p0, p1, p2, p3, t));
      if (m > peak) peak = m;
    }
    return peak;
  }

  private pushDeque(index: number, reqGain: number): void {
    while (this.dequeVal.length > this.dequeHead && (this.dequeVal[this.dequeVal.length - 1] ?? 1) >= reqGain) {
      this.dequeIdx.pop();
      this.dequeVal.pop();
    }
    this.dequeIdx.push(index);
    this.dequeVal.push(reqGain);
  }

  private limiterPush(sample: number, outSamples: number[]): void {
    const idx = this.writeIdx;
    const slot = idx % this.cap;
    this.ringSamples[slot] = sample;
    const absVal = Math.abs(sample);
    this.ringReq[slot] = absVal > this.ceilingLinear ? this.ceilingLinear / absVal : 1;
    this.writeIdx += 1;

    if (idx >= 2) {
      const j = idx - 2;
      const p0 = j === 0 ? (this.ringSamples[0] ?? 0) : (this.ringSamples[(j - 1) % this.cap] ?? 0);
      const p1 = this.ringSamples[j % this.cap] ?? 0;
      const p2 = this.ringSamples[(j + 1) % this.cap] ?? 0;
      const p3 = this.ringSamples[(j + 2) % this.cap] ?? 0;
      const segPeak = this.segmentPeak(p0, p1, p2, p3);
      if (segPeak > this.ceilingLinear) {
        const req = this.ceilingLinear / segPeak;
        const slotJ = j % this.cap;
        const slotJ1 = (j + 1) % this.cap;
        if (req < (this.ringReq[slotJ] ?? 1)) this.ringReq[slotJ] = req;
        if (req < (this.ringReq[slotJ1] ?? 1)) this.ringReq[slotJ1] = req;
      }
      this.pushDeque(j, this.ringReq[j % this.cap] ?? 1);
      if (j >= this.lookahead) {
        this.limiterEmitOne(outSamples);
      }
    }
  }

  private limiterFlush(outSamples: number[]): void {
    if (this.writeIdx === 0) return;
    if (this.writeIdx === 1) {
      this.pushDeque(0, this.ringReq[0] ?? 1);
    } else {
      const j = this.writeIdx - 2;
      const p0 = j === 0 ? (this.ringSamples[0] ?? 0) : (this.ringSamples[(j - 1) % this.cap] ?? 0);
      const p1 = this.ringSamples[j % this.cap] ?? 0;
      const p2 = this.ringSamples[(j + 1) % this.cap] ?? 0;
      const segPeak = this.segmentPeak(p0, p1, p2, p2);
      if (segPeak > this.ceilingLinear) {
        const req = this.ceilingLinear / segPeak;
        const slotJ = j % this.cap;
        const slotJ1 = (j + 1) % this.cap;
        if (req < (this.ringReq[slotJ] ?? 1)) this.ringReq[slotJ] = req;
        if (req < (this.ringReq[slotJ1] ?? 1)) this.ringReq[slotJ1] = req;
      }
      this.pushDeque(j, this.ringReq[j % this.cap] ?? 1);
      const last = this.writeIdx - 1;
      this.pushDeque(last, this.ringReq[last % this.cap] ?? 1);
    }
    while (this.emitIdx < this.writeIdx) {
      this.limiterEmitOne(outSamples);
    }
  }

  private limiterEmitOne(outSamples: number[]): void {
    while (this.dequeHead < this.dequeIdx.length && (this.dequeIdx[this.dequeHead] ?? 0) < this.emitIdx) {
      this.dequeHead += 1;
    }
    if (this.dequeHead > 256) {
      this.dequeIdx = this.dequeIdx.slice(this.dequeHead);
      this.dequeVal = this.dequeVal.slice(this.dequeHead);
      this.dequeHead = 0;
    }
    const target = this.dequeHead < this.dequeVal.length ? (this.dequeVal[this.dequeHead] ?? 1) : 1;

    if (this.emitIdx === 0) {
      // Seed attack smoother with the opening look-ahead minimum so peaks in the first 5 ms never slip through.
      this.envGain = target;
      this.smoothBuf.fill(target);
      this.smoothSum = target * this.smoothWin;
    } else {
      this.envGain = target < this.envGain ? target : this.envGain + (target - this.envGain) * this.releaseCoef;
      this.smoothSum -= this.smoothBuf[this.smoothPos] ?? 1;
      this.smoothBuf[this.smoothPos] = this.envGain;
      this.smoothSum += this.envGain;
      this.smoothPos = (this.smoothPos + 1) % this.smoothWin;
    }

    const gain = Math.min(1, Math.max(0, this.smoothSum / this.smoothWin));
    const sample = (this.ringSamples[this.emitIdx % this.cap] ?? 0) * gain;
    this.emitIdx += 1;
    this.samplesOut += 1;
    this.recordOutputPeak(sample);
    outSamples.push(sample);
  }

  private recordOutputPeak(sample: number): void {
    const mag = Math.abs(sample);
    if (mag > this.maxTruePeakLinear) this.maxTruePeakLinear = mag;

    if (this.outCount === 0) {
      this.outPrev2 = sample;
      this.outPrev1 = sample;
      this.outCurr = sample;
    } else if (this.outCount === 1) {
      this.outPrev1 = this.outCurr;
      this.outCurr = sample;
    } else {
      const seg = this.segmentPeak(this.outPrev2, this.outPrev1, this.outCurr, sample);
      if (seg > this.maxTruePeakLinear) this.maxTruePeakLinear = seg;
      this.outPrev2 = this.outPrev1;
      this.outPrev1 = this.outCurr;
      this.outCurr = sample;
    }
    this.outCount += 1;
  }

  private finalisePeakTracker(): void {
    if (this.outCount < 2) return;
    const seg = this.segmentPeak(this.outPrev2, this.outPrev1, this.outCurr, this.outCurr);
    if (seg > this.maxTruePeakLinear) this.maxTruePeakLinear = seg;
  }
}
