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
const WASM_PATH = "/vad/";

const N_FFT = 400;
const HOP = 160;
const N_BINS = N_FFT / 2 + 1;
const MEL_FLOOR = 1e-10;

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

/** Zero mean and unit variance over the whole window (population variance, epsilon 1e-7). As the reference does. */
export function normalizeWaveform(samples: Float32Array): Float32Array {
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
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = (samples[i]! - mean) / scale;
  return out;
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

let filterCache: Float64Array | null = null;

/**
 * Slaney-normalised triangular mel filters, 0 to 8 kHz, 80 bands over 201 FFT bins. Returned row-major as
 * [bin][mel]: value at bin k and mel band j is out[k * SMART_TURN_MELS + j].
 */
export function melFilterBank(): Float64Array {
  if (filterCache) return filterCache;
  const bands = SMART_TURN_MELS;
  const melMin = hertzToMel(0);
  const melMax = hertzToMel(SMART_TURN_SAMPLE_RATE / 2);
  // Band edges: bands + 2 points, evenly spaced on the mel scale, mapped back to Hz.
  const edges = new Float64Array(bands + 2);
  for (let i = 0; i < bands + 2; i++) {
    edges[i] = melToHertz(melMin + ((melMax - melMin) * i) / (bands + 1));
  }
  const out = new Float64Array(N_BINS * bands);
  const binHz = (SMART_TURN_SAMPLE_RATE / 2) / (N_BINS - 1);
  for (let k = 0; k < N_BINS; k++) {
    const f = k * binHz;
    for (let j = 0; j < bands; j++) {
      const down = -(edges[j]! - f) / (edges[j + 1]! - edges[j]!);
      const up = (edges[j + 2]! - f) / (edges[j + 2]! - edges[j + 1]!);
      const slope = Math.max(0, Math.min(down, up));
      out[k * bands + j] = slope * (2 / (edges[j + 2]! - edges[j]!));
    }
  }
  filterCache = out;
  return out;
}

type Tables = { cos: Float64Array; sin: Float64Array; hann: Float64Array };
let tableCache: Tables | null = null;

/** Twiddles for one N_FFT-point transform (cos and sin of 2πj/N) and the periodic Hann window. */
function fftTables(): Tables {
  if (tableCache) return tableCache;
  const cos = new Float64Array(N_FFT);
  const sin = new Float64Array(N_FFT);
  for (let j = 0; j < N_FFT; j++) {
    cos[j] = Math.cos((2 * Math.PI * j) / N_FFT);
    sin[j] = Math.sin((2 * Math.PI * j) / N_FFT);
  }
  // Periodic Hann, as scipy and transformers build it.
  const hann = new Float64Array(N_FFT);
  for (let n = 0; n < N_FFT; n++) hann[n] = 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / N_FFT);
  tableCache = { cos, sin, hann };
  return tableCache;
}

function smallestFactor(n: number): number {
  for (let p = 2; p * p <= n; p++) if (n % p === 0) return p;
  return n;
}

/**
 * Mixed-radix decimation-in-time FFT of `n` points read from `inRe`/`inIm` at `inOff`, `inOff + stride`, ..., written
 * contiguously to `outRe`/`outIm` from `outOff`. N_FFT = 400 = 2^4 * 5^2, so this is about 7,200 complex
 * multiply-adds per frame against 80,400 for the direct DFT. Exact to rounding: the test checks it against the direct
 * transform.
 */
function fftInto(
  inRe: Float64Array,
  inIm: Float64Array,
  inOff: number,
  stride: number,
  n: number,
  outRe: Float64Array,
  outIm: Float64Array,
  outOff: number,
): void {
  if (n === 1) {
    outRe[outOff] = inRe[inOff]!;
    outIm[outOff] = inIm[inOff]!;
    return;
  }
  const p = smallestFactor(n);
  const m = n / p;
  for (let q = 0; q < p; q++) fftInto(inRe, inIm, inOff + q * stride, stride * p, m, outRe, outIm, outOff + q * m);
  const { cos, sin } = fftTables();
  const step = N_FFT / n; // W_n^j = W_N^(j * step)
  const tRe = new Float64Array(p);
  const tIm = new Float64Array(p);
  for (let k = 0; k < m; k++) {
    for (let q = 0; q < p; q++) {
      const idx = (q * k * step) % N_FFT;
      const c = cos[idx]!;
      const s = -sin[idx]!;
      const yRe = outRe[outOff + q * m + k]!;
      const yIm = outIm[outOff + q * m + k]!;
      tRe[q] = yRe * c - yIm * s;
      tIm[q] = yRe * s + yIm * c;
    }
    for (let r = 0; r < p; r++) {
      let re = 0;
      let im = 0;
      for (let q = 0; q < p; q++) {
        const idx = (((q * r) % p) * m * step) % N_FFT; // W_p^(qr) = W_N^((qr mod p) * N / p)
        const c = cos[idx]!;
        const s = -sin[idx]!;
        re += tRe[q]! * c - tIm[q]! * s;
        im += tRe[q]! * s + tIm[q]! * c;
      }
      outRe[outOff + k + m * r] = re;
      outIm[outOff + k + m * r] = im;
    }
  }
}

/** Power spectrum (bins 0 to N_FFT/2) of one real frame of N_FFT samples. Exported for the equivalence test. */
export function framePower(frame: Float64Array, power: Float64Array = new Float64Array(N_BINS)): Float64Array {
  const zeros = new Float64Array(N_FFT);
  const re = new Float64Array(N_FFT);
  const im = new Float64Array(N_FFT);
  fftInto(frame, zeros, 0, 1, N_FFT, re, im, 0);
  for (let k = 0; k < N_BINS; k++) power[k] = re[k]! * re[k]! + im[k]! * im[k]!;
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
  const x = normalizeWaveform(samples);
  const len = x.length;
  const pad = N_FFT / 2;
  // Reflect padding (numpy "reflect": the edge sample is not repeated).
  const reflect = (i: number): number => {
    if (i < 0) return -i;
    if (i >= len) return 2 * (len - 1) - i;
    return i;
  };
  const { hann } = fftTables();
  const filters = melFilterBank();
  const frames = SMART_TURN_FRAMES;
  const bands = SMART_TURN_MELS;
  const logMel = new Float64Array(bands * frames);
  const frame = new Float64Array(N_FFT);
  const power = new Float64Array(N_BINS);

  for (let t = 0; t < frames; t++) {
    const start = t * HOP - pad;
    for (let n = 0; n < N_FFT; n++) frame[n] = hann[n]! * x[reflect(start + n)]!;
    framePower(frame, power);
    for (let j = 0; j < bands; j++) {
      let mel = 0;
      for (let k = 0; k < N_BINS; k++) {
        const w = filters[k * bands + j]!;
        if (w !== 0) mel += w * power[k]!;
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

type Loaded = { ort: typeof import("onnxruntime-web"); session: InferenceSession };
let loading: Promise<Loaded> | null = null;

/**
 * Loads the model once per page. A failed load stays failed for the page: the caller falls back to the fixed silence
 * windows. Rejects outside the browser.
 */
export function loadSmartTurn(): Promise<Loaded> {
  if (typeof window === "undefined") return Promise.reject(new Error("Smart Turn runs in the browser only"));
  if (!loading) {
    loading = (async () => {
      const ort = await import("onnxruntime-web");
      ort.env.wasm.wasmPaths = WASM_PATH;
      ort.env.wasm.numThreads = 1;
      const session = await ort.InferenceSession.create(SMART_TURN_MODEL_URL, { executionProviders: ["wasm"] });
      return { ort, session };
    })();
  }
  return loading;
}

let queue: Promise<unknown> = Promise.resolve();

/**
 * Probability (0 to 1) that the speaker has finished, from the last 8 s of 16 kHz mono audio. Runs are serialised.
 * Rejects if the model is unavailable; the caller then keeps the fixed windows.
 */
export function predictComplete(samples16k: Float32Array): Promise<number> {
  const run = queue.then(async () => {
    const { ort, session } = await loadSmartTurn();
    const features = logMelFeatures(lastSeconds(samples16k));
    const input: Tensor = new ort.Tensor("float32", features, [1, SMART_TURN_MELS, SMART_TURN_FRAMES]);
    const result = await session.run({ input_features: input });
    const output = result[session.outputNames[0]!];
    if (!output) throw new Error("Smart Turn returned no output");
    return Number(output.data[0]);
  });
  queue = run.catch(() => undefined);
  return run;
}
