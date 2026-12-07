/**
 * Pure feature extraction and constants for Pipecat Smart Turn v3 (Whisper Tiny log-mel pipeline).
 * Split into a leaf module so `smart-turn.worker.ts` never forms a circular dependency back into
 * `smart-turn.ts` (which instantiates the Web Worker via `new URL("./smart-turn.worker.ts", import.meta.url)`).
 *
 * Nothing here logs audio.
 */

export const SMART_TURN_SAMPLE_RATE = 16_000;
export const SMART_TURN_SECONDS = 8;
export const SMART_TURN_SAMPLES = SMART_TURN_SAMPLE_RATE * SMART_TURN_SECONDS;
export const SMART_TURN_MELS = 80;
export const SMART_TURN_FRAMES = 800;
/** A turn is complete when the model's probability is above this. Same rule as the sample inference.py. */
export const SMART_TURN_THRESHOLD = 0.5;
export const SMART_TURN_MODEL_URL = "/smart-turn/smart-turn-v3.2-cpu.onnx";
/** The ONNX Runtime WASM files are served from /vad/ (see scripts/copy-vad-assets.mjs). Same runtime as the VAD. */
export const SMART_TURN_WASM_PATH = "/vad/";

const N_FFT = 400;
const HOP = 160;
const N_BINS = N_FFT / 2 + 1;
const MEL_FLOOR = 1e-10;

const COS_2PI_5 = Math.cos((2 * Math.PI) / 5);
const SIN_2PI_5 = Math.sin((2 * Math.PI) / 5);
const COS_4PI_5 = Math.cos((4 * Math.PI) / 5);
const SIN_4PI_5 = Math.sin((4 * Math.PI) / 5);

export type SmartTurnPrediction = {
  complete: boolean;
  probability: number;
  inferenceMs: number;
};

export type SmartTurnWorkerRequest =
  | { type: "warmup"; id: number; modelUrl: string; wasmPath: string }
  | { type: "predict"; id: number; samples: Float32Array; modelUrl: string; wasmPath: string };

export type SmartTurnWorkerResponse =
  | { type: "ready"; id: number }
  | { type: "result"; id: number; complete: boolean; probability: number; inferenceMs: number }
  | { type: "error"; id: number; message: string };

/** Whether a model probability says the speaker has finished. */
export function isTurnComplete(probability: number): boolean {
  return probability > SMART_TURN_THRESHOLD;
}

/** The last `length` samples. Shorter input gets zeros at the beginning, so the speech sits at the end. */
export function lastSeconds(samples: Float32Array, length: number = SMART_TURN_SAMPLES): Float32Array {
  const out = new Float32Array(length);
  if (samples.length >= length) {
    out.set(samples.subarray(samples.length - length));
  } else {
    out.set(samples, length - samples.length);
  }
  return out;
}

/** Normalises `samples` to zero mean and unit population variance (epsilon 1e-7) into `out`. */
function normalizeWaveformInto(samples: Float32Array, out: Float32Array): Float32Array {
  const n = samples.length;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += samples[i]!;
  const mean = sum / n;
  let sq = 0;
  for (let i = 0; i < n; i++) {
    const d = samples[i]! - mean;
    sq += d * d;
  }
  const scale = Math.sqrt(sq / n + 1e-7);
  for (let i = 0; i < n; i++) out[i] = (samples[i]! - mean) / scale;
  return out;
}

/** Zero mean and unit variance over the whole window (population variance, epsilon 1e-7). As the reference does. */
export function normalizeWaveform(samples: Float32Array): Float32Array {
  return normalizeWaveformInto(samples, new Float32Array(samples.length));
}

/** Slaney mel scale, as librosa and transformers use it: linear below 1 kHz, logarithmic above. */
export function hertzToMel(hz: number): number {
  if (hz >= 1000) return 15 + (Math.log(hz / 1000) * 27) / Math.log(6.4);
  return (3 * hz) / 200;
}

export function melToHertz(mel: number): number {
  if (mel >= 15) return 1000 * Math.exp((Math.log(6.4) / 27) * (mel - 15));
  return (200 * mel) / 3;
}

type MelBankCache = {
  /** Row-major [bin][mel] filter weights returned by melFilterBank(). */
  byBin: Float64Array;
  /** Row-major [mel][bin] filter weights for cache-friendly dot products in logMelFeatures(). */
  byBand: Float64Array;
  /** Inclusive start FFT bin of each mel band's nonzero triangle. */
  bandStart: Int32Array;
  /** Exclusive end FFT bin of each mel band's nonzero triangle. */
  bandEnd: Int32Array;
};

let filterCache: MelBankCache | null = null;

function getMelBankCache(): MelBankCache {
  if (filterCache) return filterCache;
  const bands = SMART_TURN_MELS;
  const melMin = hertzToMel(0);
  const melMax = hertzToMel(SMART_TURN_SAMPLE_RATE / 2);
  // Band edges: bands + 2 points, evenly spaced on the mel scale, mapped back to Hz.
  const edges = new Float64Array(bands + 2);
  for (let i = 0; i < bands + 2; i++) {
    edges[i] = melToHertz(melMin + ((melMax - melMin) * i) / (bands + 1));
  }
  const byBin = new Float64Array(N_BINS * bands);
  const byBand = new Float64Array(bands * N_BINS);
  const bandStart = new Int32Array(bands).fill(N_BINS);
  const bandEnd = new Int32Array(bands);
  const binHz = SMART_TURN_SAMPLE_RATE / 2 / (N_BINS - 1);
  for (let k = 0; k < N_BINS; k++) {
    const f = k * binHz;
    for (let j = 0; j < bands; j++) {
      const down = -(edges[j]! - f) / (edges[j + 1]! - edges[j]!);
      const up = (edges[j + 2]! - f) / (edges[j + 2]! - edges[j + 1]!);
      const slope = Math.max(0, Math.min(down, up));
      const weight = slope * (2 / (edges[j + 2]! - edges[j]!));
      byBin[k * bands + j] = weight;
      byBand[j * N_BINS + k] = weight;
      if (weight !== 0) {
        if (k < bandStart[j]!) bandStart[j] = k;
        bandEnd[j] = k + 1;
      }
    }
  }
  filterCache = { byBin, byBand, bandStart, bandEnd };
  return filterCache;
}

/**
 * Slaney-normalised triangular mel filters, 0 to 8 kHz, 80 bands over 201 FFT bins. Returned row-major as
 * [bin][mel]: value at bin k and mel band j is out[k * SMART_TURN_MELS + j].
 */
export function melFilterBank(): Float64Array {
  return getMelBankCache().byBin;
}

type FftWorkspace = {
  cos: Float64Array;
  sin: Float64Array;
  hann: Float64Array;
  bufARe: Float64Array;
  bufAIm: Float64Array;
  bufBRe: Float64Array;
  bufBIm: Float64Array;
  frame: Float64Array;
  power: Float64Array;
  norm: Float32Array;
  logMel: Float64Array;
};

let workspaceCache: FftWorkspace | null = null;

/**
 * Pre-allocated twiddle factors, periodic Hann window and scratch buffers for the fixed N_FFT = 400 transform and
 * 80 x 800 log-mel spectrogram. Allocated once per realm so feature extraction performs zero per-frame heap allocations.
 */
function fftWorkspace(): FftWorkspace {
  if (workspaceCache) return workspaceCache;
  const cos = new Float64Array(N_FFT);
  const sin = new Float64Array(N_FFT);
  for (let j = 0; j < N_FFT; j++) {
    cos[j] = Math.cos((2 * Math.PI * j) / N_FFT);
    sin[j] = Math.sin((2 * Math.PI * j) / N_FFT);
  }
  // Periodic Hann, as scipy and transformers build it.
  const hann = new Float64Array(N_FFT);
  for (let n = 0; n < N_FFT; n++) hann[n] = 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / N_FFT);
  workspaceCache = {
    cos,
    sin,
    hann,
    bufARe: new Float64Array(N_FFT),
    bufAIm: new Float64Array(N_FFT),
    bufBRe: new Float64Array(N_FFT),
    bufBIm: new Float64Array(N_FFT),
    frame: new Float64Array(N_FFT),
    power: new Float64Array(N_BINS),
    norm: new Float32Array(SMART_TURN_SAMPLES),
    logMel: new Float64Array(SMART_TURN_MELS * SMART_TURN_FRAMES),
  };
  return workspaceCache;
}

/**
 * Iterative mixed-radix Stockham decimation-in-time FFT for a real 400-sample frame (400 = 2^4 * 5^2).
 * Runs four radix-2 stages followed by two radix-5 stages using pre-allocated ping-pong buffers, leaving the finished
 * complex spectrum in `ws.bufARe` / `ws.bufAIm` with zero heap allocations.
 */
function fftReal400(frame: Float64Array, ws: FftWorkspace): void {
  const { cos, sin } = ws;
  let srcRe = ws.bufARe;
  let srcIm = ws.bufAIm;
  let dstRe = ws.bufBRe;
  let dstIm = ws.bufBIm;

  srcRe.set(frame);
  srcIm.fill(0);

  // Four radix-2 stages: m = 1, 2, 4, 8 (L' = 200, 100, 50, 25).
  let m = 1;
  for (let stage = 0; stage < 4; stage++) {
    const nextL = N_FFT / (2 * m);
    const m2 = m * 2;
    const stepM = nextL * m;
    for (let k = 0; k < nextL; k++) {
      const inBase0 = k * m;
      const inBase1 = inBase0 + stepM;
      const outBase = k * m2;
      for (let j = 0; j < m; j++) {
        const aRe = srcRe[inBase0 + j]!;
        const aIm = srcIm[inBase0 + j]!;
        const bRe = srcRe[inBase1 + j]!;
        const bIm = srcIm[inBase1 + j]!;
        const idx = j * nextL;
        const c = cos[idx]!;
        const s = -sin[idx]!;
        const tRe = bRe * c - bIm * s;
        const tIm = bRe * s + bIm * c;
        dstRe[outBase + j] = aRe + tRe;
        dstIm[outBase + j] = aIm + tIm;
        dstRe[outBase + j + m] = aRe - tRe;
        dstIm[outBase + j + m] = aIm - tIm;
      }
    }
    const tmpRe = srcRe;
    srcRe = dstRe;
    dstRe = tmpRe;
    const tmpIm = srcIm;
    srcIm = dstIm;
    dstIm = tmpIm;
    m = m2;
  }

  // Two radix-5 stages: m = 16, 80 (L' = 5, 1).
  for (let stage = 0; stage < 2; stage++) {
    const nextL = N_FFT / (5 * m);
    const m5 = m * 5;
    const stepM = nextL * m;
    for (let k = 0; k < nextL; k++) {
      const inBase0 = k * m;
      const inBase1 = inBase0 + stepM;
      const inBase2 = inBase1 + stepM;
      const inBase3 = inBase2 + stepM;
      const inBase4 = inBase3 + stepM;
      const outBase = k * m5;
      for (let j = 0; j < m; j++) {
        const t0Re = srcRe[inBase0 + j]!;
        const t0Im = srcIm[inBase0 + j]!;

        const idx1 = j * nextL;
        const c1 = cos[idx1]!;
        const s1 = -sin[idx1]!;
        const r1 = srcRe[inBase1 + j]!;
        const i1 = srcIm[inBase1 + j]!;
        const t1Re = r1 * c1 - i1 * s1;
        const t1Im = r1 * s1 + i1 * c1;

        const idx2 = 2 * idx1;
        const c2 = cos[idx2]!;
        const s2 = -sin[idx2]!;
        const r2 = srcRe[inBase2 + j]!;
        const i2 = srcIm[inBase2 + j]!;
        const t2Re = r2 * c2 - i2 * s2;
        const t2Im = r2 * s2 + i2 * c2;

        const idx3 = 3 * idx1;
        const c3 = cos[idx3]!;
        const s3 = -sin[idx3]!;
        const r3 = srcRe[inBase3 + j]!;
        const i3 = srcIm[inBase3 + j]!;
        const t3Re = r3 * c3 - i3 * s3;
        const t3Im = r3 * s3 + i3 * c3;

        const idx4 = 4 * idx1;
        const c4 = cos[idx4]!;
        const s4 = -sin[idx4]!;
        const r4 = srcRe[inBase4 + j]!;
        const i4 = srcIm[inBase4 + j]!;
        const t4Re = r4 * c4 - i4 * s4;
        const t4Im = r4 * s4 + i4 * c4;

        const a1Re = t1Re + t4Re;
        const a1Im = t1Im + t4Im;
        const b1Re = t1Re - t4Re;
        const b1Im = t1Im - t4Im;

        const a2Re = t2Re + t3Re;
        const a2Im = t2Im + t3Im;
        const b2Re = t2Re - t3Re;
        const b2Im = t2Im - t3Im;

        dstRe[outBase + j] = t0Re + a1Re + a2Re;
        dstIm[outBase + j] = t0Im + a1Im + a2Im;

        const m1Re = t0Re + COS_2PI_5 * a1Re + COS_4PI_5 * a2Re;
        const m1Im = t0Im + COS_2PI_5 * a1Im + COS_4PI_5 * a2Im;
        const n1Re = SIN_2PI_5 * b1Im + SIN_4PI_5 * b2Im;
        const n1Im = -SIN_2PI_5 * b1Re - SIN_4PI_5 * b2Re;

        dstRe[outBase + j + m] = m1Re + n1Re;
        dstIm[outBase + j + m] = m1Im + n1Im;
        dstRe[outBase + j + 4 * m] = m1Re - n1Re;
        dstIm[outBase + j + 4 * m] = m1Im - n1Im;

        const m2Re = t0Re + COS_4PI_5 * a1Re + COS_2PI_5 * a2Re;
        const m2Im = t0Im + COS_4PI_5 * a1Im + COS_2PI_5 * a2Im;
        const n2Re = SIN_4PI_5 * b1Im - SIN_2PI_5 * b2Im;
        const n2Im = -SIN_4PI_5 * b1Re + SIN_2PI_5 * b2Re;

        dstRe[outBase + j + 2 * m] = m2Re + n2Re;
        dstIm[outBase + j + 2 * m] = m2Im + n2Im;
        dstRe[outBase + j + 3 * m] = m2Re - n2Re;
        dstIm[outBase + j + 3 * m] = m2Im - n2Im;
      }
    }
    const tmpRe = srcRe;
    srcRe = dstRe;
    dstRe = tmpRe;
    const tmpIm = srcIm;
    srcIm = dstIm;
    dstIm = tmpIm;
    m = m5;
  }
}

/** Power spectrum (bins 0 to N_FFT/2) of one real frame of N_FFT samples. Exported for the equivalence test. */
export function framePower(frame: Float64Array, power: Float64Array = new Float64Array(N_BINS)): Float64Array {
  const ws = fftWorkspace();
  fftReal400(frame, ws);
  const re = ws.bufARe;
  const im = ws.bufAIm;
  for (let k = 0; k < N_BINS; k++) {
    const r = re[k]!;
    const i = im[k]!;
    power[k] = r * r + i * i;
  }
  return power;
}

/**
 * Whisper-style log-mel features for one 8 s window (128000 samples at 16 kHz). Output is row-major [80][800]:
 * value at mel band j and frame t is out[j * 800 + t], the layout of the model's input_features [1, 80, 800].
 * Steps, in the reference order: normalise the waveform; centred STFT (reflect padding of 200 samples each side);
 * power; Slaney mel; log10; drop the last frame; clamp to max - 8; (x + 4) / 4.
 */
export function logMelFeatures(samples: Float32Array): Float32Array {
  if (samples.length !== SMART_TURN_SAMPLES) {
    throw new Error(`logMelFeatures expects ${SMART_TURN_SAMPLES} samples`);
  }
  const ws = fftWorkspace();
  const x = normalizeWaveformInto(samples, ws.norm);
  const len = x.length;
  const lastIdx = len - 1;
  const pad = N_FFT / 2;
  const { hann, frame, power, logMel } = ws;
  const { byBand, bandStart, bandEnd } = getMelBankCache();
  const frames = SMART_TURN_FRAMES;
  const bands = SMART_TURN_MELS;

  for (let t = 0; t < frames; t++) {
    const start = t * HOP - pad;
    if (start >= 0 && start + N_FFT <= len) {
      for (let n = 0; n < N_FFT; n++) frame[n] = hann[n]! * x[start + n]!;
    } else {
      // Reflect padding (numpy "reflect": the edge sample is not repeated).
      for (let n = 0; n < N_FFT; n++) {
        let idx = start + n;
        if (idx < 0) idx = -idx;
        else if (idx >= len) idx = 2 * lastIdx - idx;
        frame[n] = hann[n]! * x[idx]!;
      }
    }
    framePower(frame, power);
    for (let j = 0; j < bands; j++) {
      let mel = 0;
      const startBin = bandStart[j]!;
      const endBin = bandEnd[j]!;
      const row = j * N_BINS;
      for (let k = startBin; k < endBin; k++) {
        mel += byBand[row + k]! * power[k]!;
      }
      logMel[j * frames + t] = Math.log10(Math.max(mel, MEL_FLOOR));
    }
  }

  let max = -Infinity;
  for (let i = 0; i < logMel.length; i++) if (logMel[i]! > max) max = logMel[i]!;
  const floor = max - 8;
  const out = new Float32Array(logMel.length);
  for (let i = 0; i < logMel.length; i++) out[i] = (Math.max(logMel[i]!, floor) + 4) / 4;
  return out;
}
