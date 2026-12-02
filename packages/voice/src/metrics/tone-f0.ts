/**
 * F0-based Vietnamese tone error rate. Additional to the ASR tone check in text.ts (which stays as the gate).
 *
 * Pipeline (deterministic, no network):
 *  1. Decimate to 8 kHz. YIN F0 on a 30 ms window, 10 ms hop, with octave-error correction.
 *  2. Voicing: YIN aperiodicity below 0.25, F0 within 60-500 Hz, and energy within 35 dB of the utterance peak.
 *  3. Syllable segmentation: the reference text gives the syllable count (one whitespace token per syllable).
 *     Cut at the N-1 deepest energy valleys, at least 120 ms from each other and from the edges.
 *     Fewer valleys than N-1 falls back to equal durations and sets a low confidence.
 *  4. Speaker normalisation: F0 in semitones re the utterance's voiced median.
 *  5. Per-syllable features: a 5-point contour, slope, range, extrema positions, voicing fraction,
 *     mid-syllable voicing drop (glottal break), aperiodicity (breathiness or creak), jitter, duration, level.
 *  6. Tone classifier: multinomial logistic regression with fitted parameters in tone-f0-params.json.
 *     Parameters come from VIVOS train speakers only (see research_notes/voice-bench/vivos.md).
 *
 * Reference labels come from the written diacritics (viToneOfSyllable). Confidence below F0_CONFIDENCE_FLOOR
 * means not measured. A caller must not read a low-confidence value as a pass.
 */
import { resampleSinc, wavTo16kPcm } from "../fbank";
import { viToneOfSyllable, type ViTone } from "./text";
import fittedJson from "./tone-f0-params.json";

export const F0_ANALYSIS_RATE = 8_000;
const HOP = 80; // 10 ms at 8 kHz
const WIN = 240; // 30 ms YIN window
const TAU_MIN = 16; // 500 Hz
const TAU_MAX = 134; // about 60 Hz
const YIN_THRESHOLD = 0.15;
const APER_VOICED = 0.25;
const F0_MIN_HZ = 60;
const F0_MAX_HZ = 500;
const ACTIVE_DB = 35;
const MIN_SYL_FRAMES = 12; // 120 ms
/** A valley shallower than this is ripple, not a syllable boundary. */
const MIN_VALLEY_DEPTH_DB = 3;
const SMOOTH_FRAMES = 5;
const VALLEY_REACH = 25;
const SEG_CONFIDENCE_FLOOR = 0.6;
/** Below this confidence the F0 measure is reported as not measured. */
export const F0_CONFIDENCE_FLOOR = SEG_CONFIDENCE_FLOOR;

export const TONE_CLASSES: readonly ViTone[] = ["ngang", "huyen", "sac", "hoi", "nga", "nang"];
export const FEATURE_NAMES = [
  "c0", "c1", "c2", "c3", "c4", "slope", "range", "minPos", "maxPos",
  "voicing", "voicingMid", "aper", "jitter", "logDur", "dbRel",
] as const;

export interface ToneF0Params {
  version: 1;
  analysisRate: number;
  classes: ViTone[];
  featureNames: string[];
  mean: number[];
  std: number[];
  /** One row per class: feature weights, then the bias last. Inputs are standardised. */
  weights: number[][];
  fit: { trainSpeakers: number; trainSyllables: number; epochs: number; l2: number };
}

export interface SyllableFeatures {
  index: number;
  startFrame: number;
  endFrame: number;
  usable: boolean;
  x: number[];
}

export interface UtteranceAnalysis {
  syllables: SyllableFeatures[];
  segmentation: "valley" | "equal";
  /** Share of syllables whose features are usable. */
  usableFraction: number;
  confidence: number;
  frames: number;
}

export interface ToneF0Result {
  /** Syllable error rate over scored syllables, or null when not measured (confidence below the floor). */
  rate: number | null;
  perTone: Record<ViTone, { scored: number; errors: number }>;
  confidence: number;
  syllablesScored: number;
  segmentation: "valley" | "equal";
}

export interface F0Track {
  f0: Float64Array;
  voiced: Uint8Array;
  aper: Float64Array;
  db: Float64Array;
}

export const DEFAULT_TONE_F0_PARAMS = fittedJson as unknown as ToneF0Params;

/** Tokens of a reference text, one per syllable. Punctuation and digits drop out. */
export function syllablesOf(text: string): string[] {
  return text
    .normalize("NFC")
    .split(/\s+/)
    .map((t) => t.replace(/[^\p{L}\p{M}]/gu, ""))
    .filter((t) => /\p{L}/u.test(t));
}

function sampleAt(x: Float32Array, i: number): number {
  return i >= 0 && i < x.length ? (x[i] ?? 0) : 0;
}

/** YIN pitch track on the decimated signal, with octave-error correction. */
export function trackF0(pcm16k: Float32Array, inputRate = 16_000): F0Track {
  const x = inputRate === F0_ANALYSIS_RATE ? pcm16k : resampleSinc(pcm16k, inputRate, F0_ANALYSIS_RATE);
  const frames = x.length === 0 ? 0 : Math.floor((x.length - 1) / HOP) + 1;
  const f0 = new Float64Array(frames);
  const voiced = new Uint8Array(frames);
  const aper = new Float64Array(frames);
  const db = new Float64Array(frames);
  const buf = new Float64Array(WIN + TAU_MAX);
  const d = new Float64Array(TAU_MAX + 1);
  const cmnd = new Float64Array(TAU_MAX + 1);
  const half = Math.floor((WIN + TAU_MAX) / 2);
  const halfWin = WIN >> 1;

  for (let t = 0; t < frames; t += 1) {
    const centre = t * HOP;
    const start = centre - half;
    for (let k = 0; k < buf.length; k += 1) buf[k] = sampleAt(x, start + k);
    for (let tau = 1; tau <= TAU_MAX; tau += 1) {
      let s = 0;
      for (let j = 0; j < WIN; j += 1) {
        const diff = (buf[j] ?? 0) - (buf[j + tau] ?? 0);
        s += diff * diff;
      }
      d[tau] = s;
    }
    cmnd[0] = 1;
    let running = 0;
    for (let tau = 1; tau <= TAU_MAX; tau += 1) {
      running += d[tau] ?? 0;
      cmnd[tau] = running > 0 ? ((d[tau] ?? 0) * tau) / running : 1;
    }
    let pick = -1;
    for (let tau = TAU_MIN; tau < TAU_MAX; tau += 1) {
      if ((cmnd[tau] ?? 1) < YIN_THRESHOLD && (cmnd[tau] ?? 1) <= (cmnd[tau + 1] ?? 1)) {
        pick = tau;
        while (pick + 1 <= TAU_MAX && (cmnd[pick + 1] ?? 1) < (cmnd[pick] ?? 1)) pick += 1;
        break;
      }
    }
    if (pick < 0) {
      let best = TAU_MIN;
      for (let tau = TAU_MIN; tau <= TAU_MAX; tau += 1) if ((cmnd[tau] ?? 1) < (cmnd[best] ?? 1)) best = tau;
      pick = best;
    }
    const a = cmnd[pick] ?? 1;
    aper[t] = a;
    let energy = 0;
    for (let i = centre - halfWin; i < centre + halfWin; i += 1) {
      const v = sampleAt(x, i);
      energy += v * v;
    }
    db[t] = 10 * Math.log10(energy / WIN + 1e-10);
    const prev = cmnd[pick - 1] ?? 1;
    const next = cmnd[pick + 1] ?? 1;
    const denom = prev - 2 * a + next;
    const shift = pick > TAU_MIN && pick < TAU_MAX && denom !== 0 ? (0.5 * (prev - next)) / denom : 0;
    f0[t] = F0_ANALYSIS_RATE / (pick + shift);
  }

  let peak = -Infinity;
  for (let t = 0; t < frames; t += 1) peak = Math.max(peak, db[t] ?? -Infinity);
  for (let t = 0; t < frames; t += 1) {
    const hz = f0[t] ?? 0;
    voiced[t] = (aper[t] ?? 1) < APER_VOICED && hz >= F0_MIN_HZ && hz <= F0_MAX_HZ && (db[t] ?? -Infinity) > peak - ACTIVE_DB ? 1 : 0;
  }
  correctOctaves(f0, voiced);
  return { f0, voiced, aper, db };
}

/** A voiced frame about twice or half its local median is an octave error. Move it back to the median's octave. */
export function correctOctaves(f0: Float64Array, voiced: Uint8Array): void {
  const orig = Float64Array.from(f0);
  const n = orig.length;
  for (let i = 0; i < n; i += 1) {
    if (!voiced[i]) continue;
    const neigh: number[] = [];
    for (let k = Math.max(0, i - 7); k <= Math.min(n - 1, i + 7); k += 1) {
      if (k !== i && voiced[k]) neigh.push(orig[k] ?? 0);
    }
    if (neigh.length < 4) continue;
    neigh.sort((p, q) => p - q);
    const med = neigh[Math.floor(neigh.length / 2)] ?? 0;
    if (med <= 0) continue;
    const ratio = (orig[i] ?? 0) / med;
    if (ratio > 1.8 && ratio < 2.2) f0[i] = (orig[i] ?? 0) / 2;
    else if (ratio > 0.45 && ratio < 0.55) f0[i] = (orig[i] ?? 0) * 2;
  }
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((p, q) => p - q);
  return s[Math.floor(s.length / 2)] ?? 0;
}

/** Cut points for N syllables: the N-1 deepest energy valleys, or equal split with a flag. */
export function segmentSyllables(db: Float64Array, voiced: Uint8Array, count: number): { bounds: Array<[number, number]>; method: "valley" | "equal"; cutConfidence: number } {
  const n = db.length;
  let peak = -Infinity;
  for (let t = 0; t < n; t += 1) peak = Math.max(peak, db[t] ?? -Infinity);
  let a = -1;
  let b = -1;
  for (let t = 0; t < n; t += 1) {
    if ((db[t] ?? -Infinity) > peak - ACTIVE_DB) {
      if (a < 0) a = t;
      b = t + 1;
    }
  }
  if (count <= 0 || a < 0 || b - a < count * MIN_SYL_FRAMES) {
    return { bounds: [], method: "equal", cutConfidence: 0 };
  }
  if (count === 1) return { bounds: [[a, b]], method: "valley", cutConfidence: 1 };
  const s = new Float64Array(n);
  for (let t = 0; t < n; t += 1) {
    let acc = 0;
    let c = 0;
    for (let k = t - (SMOOTH_FRAMES >> 1); k <= t + (SMOOTH_FRAMES >> 1); k += 1) {
      if (k >= 0 && k < n) {
        acc += db[k] ?? 0;
        c += 1;
      }
    }
    s[t] = c ? acc / c : 0;
  }
  const cands: Array<{ at: number; depth: number }> = [];
  for (let m = a + 1; m < b - 1; m += 1) {
    const v = s[m] ?? 0;
    if (v <= (s[m - 1] ?? 0) && v < (s[m + 1] ?? 0)) {
      let maxL = -Infinity;
      for (let k = Math.max(a, m - VALLEY_REACH); k <= m; k += 1) maxL = Math.max(maxL, s[k] ?? 0);
      let maxR = -Infinity;
      for (let k = m; k <= Math.min(b - 1, m + VALLEY_REACH); k += 1) maxR = Math.max(maxR, s[k] ?? 0);
      cands.push({ at: m, depth: Math.min(maxL, maxR) - v });
    }
  }
  cands.sort((p, q) => q.depth - p.depth || p.at - q.at);
  const cuts: Array<{ at: number; depth: number }> = [];
  for (const c of cands) {
    if (cuts.length >= count - 1) break;
    if (c.depth < MIN_VALLEY_DEPTH_DB) continue;
    if (c.at - a < MIN_SYL_FRAMES || b - c.at < MIN_SYL_FRAMES) continue;
    if (cuts.every((k) => Math.abs(k.at - c.at) >= MIN_SYL_FRAMES)) cuts.push(c);
  }
  if (cuts.length < count - 1) {
    const span = b - a;
    const bounds: Array<[number, number]> = [];
    for (let i = 0; i < count; i += 1) bounds.push([a + Math.round((i * span) / count), a + Math.round(((i + 1) * span) / count)]);
    return { bounds, method: "equal", cutConfidence: 0 };
  }
  const at = cuts.map((c) => c.at).sort((p, q) => p - q);
  const bounds: Array<[number, number]> = [];
  let prev = a;
  for (const c of at) {
    bounds.push([prev, c]);
    prev = c;
  }
  bounds.push([prev, b]);
  const depthMedian = median(cuts.map((c) => c.depth));
  return { bounds, method: "valley", cutConfidence: Math.max(0, Math.min(1, depthMedian / 6)) };
}

/** Linear interpolation over sparse (index, value) points, clamped at the ends. */
function interpolateAt(idx: number[], val: number[], t: number): number {
  if (idx.length === 0) return 0;
  if (t <= (idx[0] ?? 0)) return val[0] ?? 0;
  const last = idx.length - 1;
  if (t >= (idx[last] ?? 0)) return val[last] ?? 0;
  for (let i = 1; i <= last; i += 1) {
    const hi = idx[i] ?? 0;
    if (t <= hi) {
      const lo = idx[i - 1] ?? 0;
      const w = hi === lo ? 0 : (t - lo) / (hi - lo);
      return (val[i - 1] ?? 0) * (1 - w) + (val[i] ?? 0) * w;
    }
  }
  return val[last] ?? 0;
}

export function syllableFeatures(track: F0Track, startFrame: number, endFrame: number, refHz: number): { usable: boolean; x: number[] } {
  const len = endFrame - startFrame;
  const trim = Math.floor(len * 0.1);
  const ts = startFrame + trim;
  const te = endFrame - trim;
  const span = te - ts;
  const dead = { usable: false, x: new Array<number>(FEATURE_NAMES.length).fill(0) };
  if (len < 6 || span < 4 || refHz <= 0) return dead;
  const idx: number[] = [];
  const st: number[] = [];
  for (let t = ts; t < te; t += 1) {
    if (track.voiced[t]) {
      idx.push(t - ts);
      st.push(12 * Math.log2((track.f0[t] ?? refHz) / refHz));
    }
  }
  if (idx.length < 5) return dead;
  const curve: number[] = [];
  for (let k = 0; k < 5; k += 1) curve.push(interpolateAt(idx, st, (k / 4) * (span - 1)));
  const xs = idx.map((i) => i / Math.max(1, span - 1));
  const mx = xs.reduce((p, q) => p + q, 0) / xs.length;
  const my = st.reduce((p, q) => p + q, 0) / st.length;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < xs.length; i += 1) {
    sxx += ((xs[i] ?? 0) - mx) ** 2;
    sxy += ((xs[i] ?? 0) - mx) * ((st[i] ?? 0) - my);
  }
  const slope = sxx > 0 ? sxy / sxx : 0;
  const range = Math.max(...st) - Math.min(...st);
  let minK = 0;
  let maxK = 0;
  for (let k = 1; k < 5; k += 1) {
    if ((curve[k] ?? 0) < (curve[minK] ?? 0)) minK = k;
    if ((curve[k] ?? 0) > (curve[maxK] ?? 0)) maxK = k;
  }
  let voicedSum = 0;
  let aperSum = 0;
  let midVoiced = 0;
  let jitterSum = 0;
  let jitterN = 0;
  let dbSum = 0;
  const midLo = startFrame + Math.floor(len / 3);
  const midHi = startFrame + Math.floor((2 * len) / 3);
  let midCount = 0;
  for (let t = startFrame; t < endFrame; t += 1) {
    dbSum += track.db[t] ?? 0;
    if (t >= midLo && t < midHi) midCount += 1;
    if (track.voiced[t]) {
      voicedSum += 1;
      aperSum += track.aper[t] ?? 0;
      if (t >= midLo && t < midHi) midVoiced += 1;
      if (t > startFrame && track.voiced[t - 1]) {
        jitterSum += Math.abs(12 * Math.log2((track.f0[t] ?? refHz) / (track.f0[t - 1] ?? refHz)));
        jitterN += 1;
      }
    }
  }
  const total = endFrame - startFrame;
  const x = [
    curve[0] ?? 0, curve[1] ?? 0, curve[2] ?? 0, curve[3] ?? 0, curve[4] ?? 0,
    slope,
    range,
    minK / 4,
    maxK / 4,
    voicedSum / total,
    midCount > 0 ? midVoiced / midCount : 0,
    voicedSum > 0 ? aperSum / voicedSum : 1,
    jitterN > 0 ? jitterSum / jitterN : 0,
    Math.log(total * 0.01),
    dbSum / total,
  ];
  return { usable: x.every((v) => Number.isFinite(v)), x };
}

/** Segment the utterance into `count` syllables and compute features. Level is relative to the utterance peak. */
export function analyseUtterance(track: F0Track, count: number): UtteranceAnalysis {
  const frames = track.f0.length;
  const voicedHz: number[] = [];
  for (let t = 0; t < frames; t += 1) if (track.voiced[t]) voicedHz.push(track.f0[t] ?? 0);
  const refHz = median(voicedHz);
  const seg = segmentSyllables(track.db, track.voiced, count);
  if (seg.bounds.length === 0) {
    const empty = Array.from({ length: count }, (_, index) => ({
      index, startFrame: 0, endFrame: 0, usable: false, x: new Array<number>(FEATURE_NAMES.length).fill(0),
    }));
    return { syllables: empty, segmentation: "equal", usableFraction: 0, confidence: 0, frames };
  }
  const syllables: SyllableFeatures[] = seg.bounds.map(([s, e], index) => {
    const f = syllableFeatures(track, s, e, refHz);
    return { index, startFrame: s, endFrame: e, usable: f.usable, x: f.x };
  });
  const usableFraction = syllables.filter((s) => s.usable).length / Math.max(1, count);
  const confidence = seg.method === "valley" ? usableFraction * (0.5 + 0.5 * seg.cutConfidence) : usableFraction * 0.3;
  return { syllables, segmentation: seg.method, usableFraction, confidence, frames };
}

function standardise(x: readonly number[], p: ToneF0Params): number[] {
  return x.map((v, i) => ((v ?? 0) - (p.mean[i] ?? 0)) / (p.std[i] ?? 1));
}

export function classProbabilities(x: readonly number[], p: ToneF0Params = DEFAULT_TONE_F0_PARAMS): number[] {
  const z = standardise(x, p);
  const logits = p.weights.map((w) => {
    let s = w[w.length - 1] ?? 0;
    for (let i = 0; i < z.length; i += 1) s += (w[i] ?? 0) * (z[i] ?? 0);
    return s;
  });
  const top = Math.max(...logits);
  const e = logits.map((v) => Math.exp(v - top));
  const sum = e.reduce((a, b) => a + b, 0);
  return e.map((v) => v / sum);
}

export function classifySyllable(x: readonly number[], p: ToneF0Params = DEFAULT_TONE_F0_PARAMS): ViTone {
  const probs = classProbabilities(x, p);
  let best = 0;
  for (let k = 1; k < probs.length; k += 1) if ((probs[k] ?? 0) > (probs[best] ?? 0)) best = k;
  return p.classes[best] ?? "ngang";
}

/**
 * Fit the logistic classifier. Deterministic: zero start, full-batch gradient descent, class-balanced loss.
 * Rows must come from train speakers only.
 */
export function fitToneClassifier(
  rows: ReadonlyArray<{ x: readonly number[]; y: ViTone }>,
  opts: { epochs?: number; l2?: number; learningRate?: number; trainSpeakers?: number } = {},
): ToneF0Params {
  const epochs = opts.epochs ?? 400;
  const l2 = opts.l2 ?? 1e-3;
  const lr = opts.learningRate ?? 0.3;
  const usable = rows.filter((r) => r.x.length === FEATURE_NAMES.length && r.x.every((v) => Number.isFinite(v)));
  if (usable.length < TONE_CLASSES.length * 5) throw new Error("tone classifier needs more training syllables");
  const F = FEATURE_NAMES.length;
  const K = TONE_CLASSES.length;
  const mean = new Array<number>(F).fill(0);
  for (const r of usable) for (let i = 0; i < F; i += 1) mean[i] = (mean[i] ?? 0) + (r.x[i] ?? 0);
  for (let i = 0; i < F; i += 1) mean[i] = (mean[i] ?? 0) / usable.length;
  const std = new Array<number>(F).fill(0);
  for (const r of usable) for (let i = 0; i < F; i += 1) std[i] = (std[i] ?? 0) + ((r.x[i] ?? 0) - (mean[i] ?? 0)) ** 2;
  for (let i = 0; i < F; i += 1) std[i] = Math.max(1e-6, Math.sqrt((std[i] ?? 0) / usable.length));
  const X = usable.map((r) => r.x.map((v, i) => (v - (mean[i] ?? 0)) / (std[i] ?? 1)));
  const Y = usable.map((r) => TONE_CLASSES.indexOf(r.y));
  const counts = new Array<number>(K).fill(0);
  for (const y of Y) counts[y < 0 ? 0 : y] = (counts[y < 0 ? 0 : y] ?? 0) + 1;
  const cw = counts.map((c) => (c > 0 ? usable.length / (K * c) : 0));
  const W = Array.from({ length: K }, () => new Array<number>(F + 1).fill(0));
  for (let epoch = 0; epoch < epochs; epoch += 1) {
    const grad = Array.from({ length: K }, () => new Array<number>(F + 1).fill(0));
    for (let n = 0; n < X.length; n += 1) {
      const x = X[n] ?? [];
      const y = Y[n] ?? 0;
      const logits = W.map((w) => {
        let s = w[F] ?? 0;
        for (let i = 0; i < F; i += 1) s += (w[i] ?? 0) * (x[i] ?? 0);
        return s;
      });
      const top = Math.max(...logits);
      const e = logits.map((v) => Math.exp(v - top));
      const sum = e.reduce((a, b) => a + b, 0);
      for (let k = 0; k < K; k += 1) {
        const g = ((e[k] ?? 0) / sum - (k === y ? 1 : 0)) * (cw[y < 0 ? 0 : y] ?? 1);
        const gk = grad[k] ?? [];
        for (let i = 0; i < F; i += 1) gk[i] = (gk[i] ?? 0) + (g * (x[i] ?? 0)) / X.length;
        gk[F] = (gk[F] ?? 0) + g / X.length;
      }
    }
    for (let k = 0; k < K; k += 1) {
      const wk = W[k] ?? [];
      const gk = grad[k] ?? [];
      for (let i = 0; i <= F; i += 1) {
        const reg = i < F ? l2 * (wk[i] ?? 0) : 0;
        wk[i] = (wk[i] ?? 0) - lr * ((gk[i] ?? 0) + reg);
      }
    }
  }
  return {
    version: 1,
    analysisRate: F0_ANALYSIS_RATE,
    classes: [...TONE_CLASSES],
    featureNames: [...FEATURE_NAMES],
    mean: mean.map((v) => round6(v)),
    std: std.map((v) => round6(v)),
    weights: W.map((row) => row.map((v) => round6(v))),
    fit: { trainSpeakers: opts.trainSpeakers ?? 0, trainSyllables: usable.length, epochs, l2 },
  };
}

function round6(v: number): number {
  return Math.round(v * 1e6) / 1e6;
}

/**
 * F0 tone error rate of a WAV against the written reference text.
 * `rate` is null when confidence is below F0_CONFIDENCE_FLOOR (not measured).
 * Throws when the bytes are not 16-bit WAV PCM. Callers should catch and treat that as not measured.
 */
export function toneErrorRate(wav: Uint8Array, referenceText: string, params: ToneF0Params = DEFAULT_TONE_F0_PARAMS): ToneF0Result {
  const pcm = wavTo16kPcm(wav);
  const toks = syllablesOf(referenceText);
  const perTone = Object.fromEntries(TONE_CLASSES.map((t) => [t, { scored: 0, errors: 0 }])) as Record<ViTone, { scored: number; errors: number }>;
  if (toks.length === 0) {
    return { rate: null, perTone, confidence: 0, syllablesScored: 0, segmentation: "equal" };
  }
  const analysis = analyseUtterance(trackF0(pcm, 16_000), toks.length);
  const trusted = analysis.confidence >= F0_CONFIDENCE_FLOOR;
  let scored = 0;
  let errors = 0;
  if (trusted) {
    for (const syl of analysis.syllables) {
      if (!syl.usable) continue;
      const ref = viToneOfSyllable(toks[syl.index] ?? "");
      const pred = classifySyllable(syl.x, params);
      perTone[ref].scored += 1;
      scored += 1;
      if (pred !== ref) {
        perTone[ref].errors += 1;
        errors += 1;
      }
    }
  }
  return {
    rate: trusted && scored > 0 ? errors / scored : null,
    perTone,
    confidence: round6(analysis.confidence),
    syllablesScored: trusted ? scored : 0,
    segmentation: analysis.segmentation,
  };
}

/** Southern view: hỏi and ngã merge into one class. Used for the 5-class report. */
export function southernClass(tone: ViTone): string {
  return tone === "hoi" || tone === "nga" ? "hoi_nga" : tone;
}
