/**
 * Pipecat Smart Turn v3: an audio-native end-of-turn model, run in the browser by onnxruntime-web.
 * Browser only for the model. The feature code (lastSeconds, normalizeWaveform, logMelFeatures) is pure.
 *
 * Input contract, confirmed from primary sources on 2026-12-02:
 * - Model card, BSD-2-Clause, 8M parameters, Whisper Tiny encoder with a linear head:
 *   https://huggingface.co/pipecat-ai/smart-turn-v3
 * - Repo README: "Smart Turn takes 16kHz mono PCM audio as input", "Up to 8 seconds of audio is supported", short
 *   input gets padding at the beginning; licence "BSD 2-clause": https://github.com/pipecat-ai/smart-turn
 * - inference.py (sample code): https://raw.githubusercontent.com/pipecat-ai/smart-turn/main/inference.py
 *   WhisperFeatureExtractor(chunk_length=8); called with sampling_rate=16000, padding="max_length",
 *   max_length=8*16000, truncation=True, do_normalize=True; session input "input_features" (float32);
 *   probability = outputs[0][0]; prediction = 1 if probability > 0.5.
 * - audio_utils.py truncate_audio_to_last_n_seconds: keeps the last 8 s, or pads zeros at the beginning:
 *   https://raw.githubusercontent.com/pipecat-ai/smart-turn/main/audio_utils.py
 * - transformers WhisperFeatureExtractor (Apache-2.0), feature_size=80, n_fft=400, hop_length=160, Slaney mel filters
 *   0 to 8000 Hz, power spectrum, log10, floor 1e-10, drop the last frame, clamp to max-8, (x+4)/4. With do_normalize,
 *   the waveform (not the features) gets zero mean and unit variance before the STFT:
 *   https://github.com/huggingface/transformers/blob/main/src/transformers/models/whisper/feature_extraction_whisper.py
 * - The ONNX file (smart-turn-v3.1-cpu.onnx, the name inference.py uses) was read with onnx: input "input_features"
 *   float32 [batch, 80, 800]; output "logits" float32 [batch, 1]; the graph ends in a Sigmoid node, so the output is
 *   already a probability.
 * - Feature values were checked against the transformers implementation: see test/unit/smart-turn.test.ts.
 *
 * Model file: https://huggingface.co/pipecat-ai/smart-turn-v3/resolve/main/smart-turn-v3.1-cpu.onnx
 * served from /smart-turn/ by scripts/fetch-smart-turn.mjs (sha256 pinned there).
 *
 * Nothing here logs audio.
 */

import type { InferenceSession, Tensor } from "onnxruntime-web";

export const SMART_TURN_SAMPLE_RATE = 16_000;
export const SMART_TURN_SECONDS = 8;
export const SMART_TURN_SAMPLES = SMART_TURN_SAMPLE_RATE * SMART_TURN_SECONDS;
export const SMART_TURN_MELS = 80;
export const SMART_TURN_FRAMES = 800;
/** A turn is complete when the model's probability is above this. Same rule as the sample inference.py. */
export const SMART_TURN_THRESHOLD = 0.5;
export const SMART_TURN_MODEL_URL = "/smart-turn/smart-turn-v3.1-cpu.onnx";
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

type WorkerRequestPayload =
  | { type: "warmup"; modelUrl: string; wasmPath: string }
  | { type: "predict"; samples: Float32Array; modelUrl: string; wasmPath: string };

type PendingRequest = {
  resolve: (response: SmartTurnWorkerResponse) => void;
  reject: (error: Error) => void;
};

type Loaded = { ort: typeof import("onnxruntime-web"); session: InferenceSession };

let worker: Worker | null = null;
let workerFailed = false;
let nextRequestId = 1;
const pendingRequests = new Map<number, PendingRequest>();

let directLoading: Promise<Loaded> | null = null;
let warmupPromise: Promise<void> | null = null;
let queue: Promise<unknown> = Promise.resolve();

function resolveAssetUrl(path: string): string {
  if (typeof window !== "undefined" && window.location?.origin && window.location.origin !== "null") {
    try {
      return new URL(path, window.location.origin).href;
    } catch {
      return path;
    }
  }
  return path;
}

function failWorker(reason: string): void {
  workerFailed = true;
  const current = worker;
  worker = null;
  if (current) {
    try {
      current.terminate();
    } catch {
      // Ignore cleanup errors when shutting down a broken worker.
    }
  }
  const error = new Error(reason);
  for (const entry of pendingRequests.values()) entry.reject(error);
  pendingRequests.clear();
}

function getWorker(): Worker | null {
  if (workerFailed || typeof Worker === "undefined") return null;
  if (worker) return worker;
  try {
    const instance = new Worker(new URL("./smart-turn.worker.ts", import.meta.url), { type: "module" });
    instance.addEventListener("message", (event: MessageEvent<SmartTurnWorkerResponse>) => {
      const msg = event.data;
      if (!msg || typeof msg.id !== "number") return;
      const entry = pendingRequests.get(msg.id);
      if (!entry) return;
      pendingRequests.delete(msg.id);
      if (msg.type === "error") {
        entry.reject(new Error(msg.message));
      } else {
        entry.resolve(msg);
      }
    });
    instance.addEventListener("error", () => {
      failWorker("Smart Turn worker failed to initialise");
    });
    instance.addEventListener("messageerror", () => {
      failWorker("Smart Turn worker message decoding failed");
    });
    worker = instance;
    return instance;
  } catch {
    workerFailed = true;
    return null;
  }
}

function callWorker(payload: WorkerRequestPayload, transfer?: Transferable[]): Promise<SmartTurnWorkerResponse> {
  const instance = getWorker();
  if (!instance) return Promise.reject(new Error("Smart Turn worker unavailable"));
  const id = nextRequestId++;
  return new Promise<SmartTurnWorkerResponse>((resolve, reject) => {
    pendingRequests.set(id, { resolve, reject });
    try {
      const message: SmartTurnWorkerRequest = { ...payload, id };
      if (transfer && transfer.length > 0) {
        instance.postMessage(message, transfer);
      } else {
        instance.postMessage(message);
      }
    } catch (error) {
      pendingRequests.delete(id);
      const err = error instanceof Error ? error : new Error("Smart Turn worker postMessage failed");
      failWorker(err.message);
      reject(err);
    }
  });
}

function loadDirect(): Promise<Loaded> {
  if (typeof window === "undefined") return Promise.reject(new Error("Smart Turn runs in the browser only"));
  if (!directLoading) {
    directLoading = (async () => {
      const ort = await import("onnxruntime-web");
      ort.env.wasm.wasmPaths = SMART_TURN_WASM_PATH;
      ort.env.wasm.numThreads = 1;
      const session = await ort.InferenceSession.create(SMART_TURN_MODEL_URL, { executionProviders: ["wasm"] });
      return { ort, session };
    })();
  }
  return directLoading;
}

async function predictDirect(samples16k: Float32Array): Promise<SmartTurnPrediction> {
  const started = performance.now();
  const { ort, session } = await loadDirect();
  const features = logMelFeatures(lastSeconds(samples16k));
  const input: Tensor = new ort.Tensor("float32", features, [1, SMART_TURN_MELS, SMART_TURN_FRAMES]);
  const result = await session.run({ input_features: input });
  const output = result[session.outputNames[0]!];
  if (!output) throw new Error("Smart Turn returned no output");
  const probability = Number(output.data[0]);
  return {
    complete: isTurnComplete(probability),
    probability,
    inferenceMs: performance.now() - started,
  };
}

/**
 * Loads the model once per page, preferring a dedicated Web Worker when available so FFT and ONNX WASM stay off the
 * main thread. Falls back cleanly to the direct main-thread runtime if Worker is unavailable or fails to initialise.
 * A failed load stays failed for the page: the caller falls back to the fixed silence windows. Rejects outside the
 * browser.
 */
export function loadSmartTurn(): Promise<void> {
  if (typeof window === "undefined") return Promise.reject(new Error("Smart Turn runs in the browser only"));
  if (!warmupPromise) {
    warmupPromise = (async () => {
      if (!workerFailed && typeof Worker !== "undefined") {
        try {
          const res = await callWorker({
            type: "warmup",
            modelUrl: resolveAssetUrl(SMART_TURN_MODEL_URL),
            wasmPath: resolveAssetUrl(SMART_TURN_WASM_PATH),
          });
          if (res.type === "ready") return;
        } catch {
          // Worker unavailable or failed to initialise; fall back to the direct main-thread path.
          failWorker("Smart Turn worker warmup failed");
        }
      }
      await loadDirect();
    })();
  }
  return warmupPromise;
}

/**
 * Runs Smart Turn on the last 8 s of 16 kHz mono audio and returns the verdict, probability and inference duration.
 * Uses the dedicated Web Worker automatically in the browser, transferring a copied buffer so the caller's slice is
 * never detached and the main thread performs no FFT or WASM work. Falls back cleanly to the direct path when Worker
 * is unavailable or fails to initialise. Runs are serialised.
 */
export function predictTurn(samples16k: Float32Array): Promise<SmartTurnPrediction> {
  if (typeof window === "undefined") return Promise.reject(new Error("Smart Turn runs in the browser only"));
  const run = queue.then(async (): Promise<SmartTurnPrediction> => {
    if (!workerFailed && typeof Worker !== "undefined") {
      const tail =
        samples16k.length > SMART_TURN_SAMPLES
          ? samples16k.subarray(samples16k.length - SMART_TURN_SAMPLES)
          : samples16k;
      const copy = new Float32Array(tail);
      try {
        const res = await callWorker(
          {
            type: "predict",
            samples: copy,
            modelUrl: resolveAssetUrl(SMART_TURN_MODEL_URL),
            wasmPath: resolveAssetUrl(SMART_TURN_WASM_PATH),
          },
          [copy.buffer],
        );
        if (res.type !== "result") throw new Error("Unexpected Smart Turn worker response");
        return {
          complete: res.complete,
          probability: res.probability,
          inferenceMs: res.inferenceMs,
        };
      } catch {
        // Worker failed: disable it for this page and retry via the direct main-thread path.
        failWorker("Smart Turn worker prediction failed");
      }
    }
    return predictDirect(samples16k);
  });
  queue = run.catch(() => undefined);
  return run;
}

/**
 * Probability (0 to 1) that the speaker has finished, from the last 8 s of 16 kHz mono audio. Runs are serialised.
 * Rejects if the model is unavailable; the caller then keeps the fixed windows.
 */
export function predictComplete(samples16k: Float32Array): Promise<number> {
  return predictTurn(samples16k).then((prediction) => prediction.probability);
}

/** Terminates any active Smart Turn worker and resets cached handles so the next call re-initialises cleanly. */
export function disposeSmartTurn(): void {
  const current = worker;
  worker = null;
  workerFailed = false;
  warmupPromise = null;
  directLoading = null;
  nextRequestId = 1;
  const error = new Error("Smart Turn disposed");
  for (const entry of pendingRequests.values()) entry.reject(error);
  pendingRequests.clear();
  if (current) {
    try {
      current.terminate();
    } catch {
      // Ignore terminate errors during teardown.
    }
  }
}
