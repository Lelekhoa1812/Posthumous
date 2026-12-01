/**
 * SpeechBrain ECAPA feature front end.
 *
 * Matches `speechbrain.lobes.features.Fbank` in SpeechBrain 1.1.2 with the
 * inference yaml of `speechbrain/spkrec-ecapa-voxceleb`
 * (revision 0f99f2d0ebe89ac095bcc5903c4dd8f72b367286):
 * 16 kHz, 400-point FFT, 25 ms periodic Hamming, 10 ms hop, 80 mel bins,
 * 0–8 kHz, triangular filters, 10*log10 with amin 1e-10 and top_db 80,
 * then per-utterance mean subtraction.
 *
 * This front end does not apply pre-emphasis or dither. It does not divide
 * by the standard deviation (`std_norm: False` on the sentence normaliser).
 */

import { parseWav } from "./audio/wav";

export const SPEECHBRAIN_FBANK = {
  sampleRate: 16000,
  nFft: 400,
  nMels: 80,
  winLengthMs: 25,
  hopLengthMs: 10,
  window: "hamming-periodic",
  preEmphasis: 0,
  dither: 0,
  fMinHz: 0,
  fMaxHz: 8000,
  log: "db10",
  amin: 1e-10,
  topDb: 80,
  refValue: 1,
  meanNorm: "sentence",
  stdNorm: false,
} as const;

const N_FFT = SPEECHBRAIN_FBANK.nFft;
const N_MELS = SPEECHBRAIN_FBANK.nMels;
const HOP = Math.round((SPEECHBRAIN_FBANK.sampleRate / 1000) * SPEECHBRAIN_FBANK.hopLengthMs);
const N_STFT = N_FFT / 2 + 1;

export interface FbankMatrix {
  frames: number;
  mels: number;
  /** Row-major [frames, mels]. */
  data: Float32Array;
}

/** Unnormalised power of bins 0..n/2. Used by the filterbank and by tests. */
export function dftPower(frame: Float64Array): Float64Array {
  const { re, im } = bluestein.dft(frame);
  const power = new Float64Array(N_STFT);
  for (let k = 0; k < N_STFT; k += 1) {
    const r = re[k] ?? 0;
    const i = im[k] ?? 0;
    power[k] = r * r + i * i;
  }
  return power;
}

/**
 * Log-mel energies in dB, before mean subtraction.
 * `sampleRate` other than 16 kHz is resampled with a windowed sinc.
 */
export function speechBrainLogMel(samples: Float32Array, sampleRate = SPEECHBRAIN_FBANK.sampleRate): FbankMatrix {
  const pcm = sampleRate === SPEECHBRAIN_FBANK.sampleRate ? samples : resampleSinc(samples, sampleRate, SPEECHBRAIN_FBANK.sampleRate);
  if (pcm.length === 0) {
    throw new Error("speaker audio is empty");
  }
  const frames = 1 + Math.floor(pcm.length / HOP);
  const data = new Float32Array(frames * N_MELS);
  const padded = padCentre(pcm, N_FFT / 2);
  const windowed = new Float64Array(N_FFT);
  let peak = Number.NEGATIVE_INFINITY;
  for (let t = 0; t < frames; t += 1) {
    const start = t * HOP;
    for (let n = 0; n < N_FFT; n += 1) {
      windowed[n] = (padded[start + n] ?? 0) * (HAMMING[n] ?? 0);
    }
    const power = dftPower(windowed);
    for (let m = 0; m < N_MELS; m += 1) {
      let energy = 0;
      for (let k = 0; k < N_STFT; k += 1) {
        energy += (power[k] ?? 0) * (MEL_MATRIX[k * N_MELS + m] ?? 0);
      }
      const db =
        10 * Math.log10(Math.max(energy, SPEECHBRAIN_FBANK.amin)) -
        10 * Math.log10(Math.max(SPEECHBRAIN_FBANK.amin, SPEECHBRAIN_FBANK.refValue));
      data[t * N_MELS + m] = db;
      if (db > peak) peak = db;
    }
  }
  const floor = peak - SPEECHBRAIN_FBANK.topDb;
  for (let i = 0; i < data.length; i += 1) {
    const value = data[i] ?? 0;
    if (value < floor) data[i] = floor;
  }
  return { frames, mels: N_MELS, data };
}

/** Subtract the mean of each mel bin over time. Does not scale by the standard deviation. */
export function sentenceMeanNorm(db: Float32Array, frames: number, mels: number): Float32Array {
  const out = new Float32Array(db.length);
  for (let m = 0; m < mels; m += 1) {
    let sum = 0;
    for (let t = 0; t < frames; t += 1) sum += db[t * mels + m] ?? 0;
    const mean = frames > 0 ? sum / frames : 0;
    for (let t = 0; t < frames; t += 1) out[t * mels + m] = (db[t * mels + m] ?? 0) - mean;
  }
  return out;
}

/** Log-mel filterbank plus per-utterance mean subtraction. This is the ECAPA input. */
export function speechBrainFbank(samples: Float32Array, sampleRate = SPEECHBRAIN_FBANK.sampleRate): FbankMatrix {
  const mel = speechBrainLogMel(samples, sampleRate);
  return { frames: mel.frames, mels: mel.mels, data: sentenceMeanNorm(mel.data, mel.frames, mel.mels) };
}

/**
 * Decode 16-bit WAV PCM and return 16 kHz mono samples.
 * Stereo is averaged. Other rates go through `resampleSinc`.
 */
export function wavTo16kPcm(bytes: Uint8Array): Float32Array {
  const parsed = parseWav(bytes, { minMs: 0, maxMs: 600_000, minRate: 8_000, maxRate: 96_000 });
  if (!parsed.ok) {
    throw new Error(`speaker audio is not 16-bit WAV PCM (${parsed.reason})`);
  }
  if (parsed.wav.sampleRate === SPEECHBRAIN_FBANK.sampleRate) return parsed.wav.samples;
  return resampleSinc(parsed.wav.samples, parsed.wav.sampleRate, SPEECHBRAIN_FBANK.sampleRate);
}

/**
 * Windowed-sinc resample. This is not the torchaudio kernel.
 * The bench parity path uses 16 kHz files, so this path is not in that comparison.
 */
export function resampleSinc(samples: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate) return samples;
  if (!(fromRate > 0) || !(toRate > 0)) throw new Error("sample rate must be positive");
  const outLen = Math.max(1, Math.round((samples.length * toRate) / fromRate));
  const out = new Float32Array(outLen);
  const scale = fromRate / toRate;
  const cutoff = Math.min(1, toRate / fromRate);
  const half = 16;
  for (let i = 0; i < outLen; i += 1) {
    const src = i * scale;
    const i0 = Math.floor(src);
    let acc = 0;
    let norm = 0;
    for (let k = i0 - half; k <= i0 + half; k += 1) {
      const x = src - k;
      const hann = 0.5 + 0.5 * Math.cos((Math.PI * x) / (half + 1));
      const sinc = x === 0 ? cutoff : (Math.sin(Math.PI * cutoff * x) / (Math.PI * x));
      const weight = sinc * hann;
      norm += weight;
      if (k >= 0 && k < samples.length) acc += (samples[k] ?? 0) * weight;
    }
    out[i] = norm === 0 ? 0 : acc / norm;
  }
  return out;
}

function padCentre(samples: Float32Array, pad: number): Float64Array {
  const out = new Float64Array(samples.length + pad * 2);
  for (let i = 0; i < samples.length; i += 1) out[pad + i] = samples[i] ?? 0;
  return out;
}

function hammingPeriodic(n: number): Float64Array {
  const w = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    w[i] = 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / n);
  }
  return w;
}

function hzToMel(hz: number): number {
  return 2595 * Math.log10(1 + hz / 700);
}

function melToHz(mel: number): number {
  return 700 * (10 ** (mel / 2595) - 1);
}

function linspace(start: number, end: number, steps: number): Float64Array {
  const out = new Float64Array(steps);
  if (steps === 1) {
    out[0] = start;
    return out;
  }
  for (let i = 0; i < steps; i += 1) out[i] = start + ((end - start) * i) / (steps - 1);
  return out;
}

/** Triangular mel matrix, shape [nStft, nMels], SpeechBrain `Filterbank` with frozen centres. */
function buildMelMatrix(): Float64Array {
  const mel = linspace(hzToMel(SPEECHBRAIN_FBANK.fMinHz), hzToMel(SPEECHBRAIN_FBANK.fMaxHz), N_MELS + 2);
  const hz = new Float64Array(mel.length);
  for (let i = 0; i < mel.length; i += 1) hz[i] = melToHz(mel[i] ?? 0);
  const band = new Float64Array(N_MELS);
  const centre = new Float64Array(N_MELS);
  for (let i = 0; i < N_MELS; i += 1) {
    band[i] = (hz[i + 1] ?? 0) - (hz[i] ?? 0);
    centre[i] = hz[i + 1] ?? 0;
  }
  const freqs = linspace(0, SPEECHBRAIN_FBANK.sampleRate / 2, N_STFT);
  const matrix = new Float64Array(N_STFT * N_MELS);
  for (let m = 0; m < N_MELS; m += 1) {
    const c = centre[m] ?? 0;
    const b = band[m] ?? 1;
    for (let k = 0; k < N_STFT; k += 1) {
      const slope = ((freqs[k] ?? 0) - c) / b;
      const left = slope + 1;
      const right = -slope + 1;
      matrix[k * N_MELS + m] = Math.max(0, Math.min(left, right));
    }
  }
  return matrix;
}

const HAMMING = hammingPeriodic(N_FFT);
const MEL_MATRIX = buildMelMatrix();

function fftRadix2(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i] ?? 0;
      re[i] = re[j] ?? 0;
      re[j] = tr;
      const ti = im[i] ?? 0;
      im[i] = im[j] ?? 0;
      im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wLenRe = Math.cos(ang);
    const wLenIm = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      const half = len >> 1;
      for (let j = 0; j < half; j += 1) {
        const uRe = re[i + j] ?? 0;
        const uIm = im[i + j] ?? 0;
        const vRe = (re[i + j + half] ?? 0) * wRe - (im[i + j + half] ?? 0) * wIm;
        const vIm = (re[i + j + half] ?? 0) * wIm + (im[i + j + half] ?? 0) * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nextRe = wRe * wLenRe - wIm * wLenIm;
        wIm = wRe * wLenIm + wIm * wLenRe;
        wRe = nextRe;
      }
    }
  }
}

function ifftRadix2(re: Float64Array, im: Float64Array): void {
  for (let i = 0; i < im.length; i += 1) im[i] = -(im[i] ?? 0);
  fftRadix2(re, im);
  const n = re.length;
  for (let i = 0; i < n; i += 1) {
    re[i] = (re[i] ?? 0) / n;
    im[i] = -((im[i] ?? 0) / n);
  }
}

/** Bluestein DFT so the 400-point SpeechBrain FFT stays exact (400 is not a power of two). */
class Bluestein {
  private readonly n: number;
  private readonly m: number;
  private readonly cos: Float64Array;
  private readonly sin: Float64Array;
  private readonly bRe: Float64Array;
  private readonly bIm: Float64Array;
  private readonly aRe: Float64Array;
  private readonly aIm: Float64Array;

  constructor(n: number) {
    this.n = n;
    this.m = 1 << Math.ceil(Math.log2(2 * n - 1));
    this.cos = new Float64Array(n);
    this.sin = new Float64Array(n);
    for (let k = 0; k < n; k += 1) {
      const theta = (Math.PI * k * k) / n;
      this.cos[k] = Math.cos(theta);
      this.sin[k] = Math.sin(theta);
    }
    this.bRe = new Float64Array(this.m);
    this.bIm = new Float64Array(this.m);
    this.bRe[0] = this.cos[0] ?? 1;
    this.bIm[0] = this.sin[0] ?? 0;
    for (let k = 1; k < n; k += 1) {
      this.bRe[k] = this.cos[k] ?? 0;
      this.bIm[k] = this.sin[k] ?? 0;
      this.bRe[this.m - k] = this.cos[k] ?? 0;
      this.bIm[this.m - k] = this.sin[k] ?? 0;
    }
    fftRadix2(this.bRe, this.bIm);
    this.aRe = new Float64Array(this.m);
    this.aIm = new Float64Array(this.m);
  }

  dft(frame: Float64Array): { re: Float64Array; im: Float64Array } {
    const { n, m, cos, sin, bRe, bIm, aRe, aIm } = this;
    aRe.fill(0);
    aIm.fill(0);
    for (let k = 0; k < n; k += 1) {
      const x = frame[k] ?? 0;
      aRe[k] = x * (cos[k] ?? 0);
      aIm[k] = -x * (sin[k] ?? 0);
    }
    fftRadix2(aRe, aIm);
    for (let i = 0; i < m; i += 1) {
      const ar = aRe[i] ?? 0;
      const ai = aIm[i] ?? 0;
      const br = bRe[i] ?? 0;
      const bi = bIm[i] ?? 0;
      aRe[i] = ar * br - ai * bi;
      aIm[i] = ar * bi + ai * br;
    }
    ifftRadix2(aRe, aIm);
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    for (let k = 0; k < n; k += 1) {
      const ar = aRe[k] ?? 0;
      const ai = aIm[k] ?? 0;
      const c = cos[k] ?? 0;
      const s = sin[k] ?? 0;
      re[k] = ar * c + ai * s;
      im[k] = ai * c - ar * s;
    }
    return { re, im };
  }
}

const bluestein = new Bluestein(N_FFT);
