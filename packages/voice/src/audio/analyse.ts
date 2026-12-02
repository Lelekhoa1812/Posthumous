import { MIN_SAMPLE_SPEECH_MS } from "../cut";
import type { WavInfo } from "./wav";

const SILENCE_DB = -120;
const FRAME_MS = 20;
const HOP_MS = 10;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function linToDbfs(lin: number): number {
  if (!Number.isFinite(lin) || lin <= 0) {
    return SILENCE_DB;
  }
  return Math.max(SILENCE_DB, 20 * Math.log10(lin));
}

/**
 * A chord under the whole file. The quiet frames stay loud, and they are not one voice harmonic series.
 * Speech with a pause fails the floor test. One voice fails the inharmonic-peak test.
 */
function sustainedBed(sortedFrameRms: readonly number[], samples: Float32Array, sampleRate: number): boolean {
  const n = sortedFrameRms.length;
  if (n < 8 || sampleRate < 8000 || samples.length < 2048) return false;
  const p10 = sortedFrameRms[Math.max(0, Math.floor(n * 0.1))] ?? 0;
  const p50 = sortedFrameRms[Math.floor(n * 0.5)] ?? 0;
  if (p50 < 1e-3 || p10 < p50 * 0.45) return false;
  return inharmonicPeakCount(samples, sampleRate) >= 2;
}

function inharmonicPeakCount(samples: Float32Array, sampleRate: number): number {
  let n = 1 << Math.ceil(Math.log2(Math.max(512, Math.min(samples.length, Math.round(sampleRate / 8)))));
  if (n > samples.length) n >>= 1;
  if (n < 512) return 0;
  const start = Math.floor((samples.length - n) / 2);
  const windowed = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
    windowed[i] = (samples[start + i] ?? 0) * w;
  }
  const binHz = sampleRate / n;
  const b0 = Math.max(1, Math.ceil(150 / binHz));
  const b1 = Math.min(Math.floor(n / 2) - 2, Math.floor(1500 / binHz));
  const mags: { hz: number; mag: number }[] = [];
  let maxMag = 0;
  for (let k = b0; k <= b1; k += 1) {
    let real = 0;
    let imag = 0;
    const angle = (-2 * Math.PI * k) / n;
    for (let i = 0; i < n; i += 1) {
      const phase = angle * i;
      const x = windowed[i] ?? 0;
      real += x * Math.cos(phase);
      imag += x * Math.sin(phase);
    }
    const mag = Math.hypot(real, imag);
    if (mag > maxMag) maxMag = mag;
    mags.push({ hz: k * binHz, mag });
  }
  if (maxMag <= 0) return 0;
  const peaks: number[] = [];
  for (let i = 1; i < mags.length - 1; i += 1) {
    const mag = mags[i]?.mag ?? 0;
    if (mag < maxMag * 0.25) continue;
    if (mag <= (mags[i - 1]?.mag ?? 0) || mag < (mags[i + 1]?.mag ?? 0)) continue;
    const hz = mags[i]?.hz ?? 0;
    const last = peaks[peaks.length - 1];
    if (last !== undefined && Math.abs(hz - last) < Math.max(12, binHz * 1.5)) {
      if (mag > (mags.find((row) => row.hz === last)?.mag ?? 0)) peaks[peaks.length - 1] = hz;
      continue;
    }
    peaks.push(hz);
  }
  const fundamental = peaks[0];
  if (fundamental === undefined) return 0;
  let extra = 0;
  for (const hz of peaks.slice(1)) {
    const ratio = hz / fundamental;
    const nearest = Math.round(ratio);
    if (nearest < 2 || Math.abs(ratio - nearest) / nearest > 0.03) extra += 1;
  }
  return extra;
}

const DRONE_BAND_HZ: [number, number] = [40, 1500];
const DRONE_FRAMES = 24;

/** Power spectrum of one Hann-windowed frame, for bins k0..k1 (index 0 is bin k0). Naive DFT: only a few frames are read. */
function framePower(samples: Float32Array, start: number, n: number, k0: number, k1: number): Float64Array {
  const out = new Float64Array(k1 - k0 + 1);
  const windowed = new Float64Array(n);
  for (let i = 0; i < n; i += 1) windowed[i] = (samples[start + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)));
  for (let k = k0; k <= k1; k += 1) {
    let real = 0;
    let imag = 0;
    const angle = (-2 * Math.PI * k) / n;
    for (let i = 0; i < n; i += 1) {
      const phase = angle * i;
      const x = windowed[i] ?? 0;
      real += x * Math.cos(phase);
      imag += x * Math.sin(phase);
    }
    out[k - k0] = real * real + imag * imag;
  }
  return out;
}

/**
 * A drone under speech: a steady tone that is still there in the quiet frames. Speech harmonics drop out in pauses,
 * so a peak that holds in at least 80 % of the quietest half of the frames is a bed, not the voice.
 * Only checked when the level changes across the file. A steady tone on its own is handled as the tone (see analyseSpeech).
 */
export function droneBed(samples: Float32Array, sampleRate: number): boolean {
  const n = 1 << Math.ceil(Math.log2(Math.max(512, Math.round(sampleRate / 8))));
  if (samples.length < n * 4) return false;
  const rows: { start: number; rms: number }[] = [];
  for (let f = 0; f < DRONE_FRAMES; f += 1) {
    const start = Math.floor(((samples.length - n) * f) / (DRONE_FRAMES - 1));
    let e = 0;
    for (let i = 0; i < n; i += 1) e += (samples[start + i] ?? 0) ** 2;
    rows.push({ start, rms: Math.sqrt(e / n) });
  }
  rows.sort((a, b) => a.rms - b.rms);
  const quietest = rows[0]?.rms ?? 0;
  const loudest = rows[rows.length - 1]?.rms ?? 0;
  if (quietest <= 1e-4 || loudest < quietest * 3) return false;
  const quiet = rows.slice(0, Math.floor(DRONE_FRAMES / 2));
  const binHz = sampleRate / n;
  const k0 = Math.max(1, Math.ceil(DRONE_BAND_HZ[0] / binHz));
  const k1 = Math.min(Math.floor(n / 2) - 2, Math.floor(DRONE_BAND_HZ[1] / binHz));
  if (k1 <= k0 + 12) return false;
  const spectra = quiet.map((row) => framePower(samples, row.start, n, k0, k1));
  const loud = rows.slice(Math.ceil(DRONE_FRAMES / 2));
  let loudSpectra: Float64Array[] | null = null;
  const need = Math.ceil(quiet.length * 0.8);
  // A drone bin must stand 10× above the mean of the whole band in the quiet frames. Broadband hiss does not reach that.
  const bandMeans = spectra.map((spectrum) => Math.max(spectrum.reduce((a, b) => a + b, 0) / spectrum.length, 1e-18));
  for (let i = 0; i < k1 - k0; i += 1) {
    let holds = 0;
    spectra.forEach((spectrum, frame) => {
      if ((spectrum[i] ?? 0) >= 10 * (bandMeans[frame] ?? 1)) holds += 1;
    });
    if (holds < need) continue;
    // A drone keeps its level whether the person speaks loudly or softly. A steady-pitched voice's own F0 bin
    // swells with loudness (Borman's 100 Hz fundamental held in his quieter frames). Only a level-stable peak is a bed.
    loudSpectra ??= loud.map((row) => framePower(samples, row.start, n, k0, k1));
    const quietLevel = median(spectra.map((spectrum) => spectrum[i] ?? 0));
    const loudLevel = median(loudSpectra.map((spectrum) => spectrum[i] ?? 0));
    const quietPowers = spectra.map((spectrum) => spectrum[i] ?? 0);
    const mean = quietPowers.reduce((a, b) => a + b, 0) / quietPowers.length;
    const sd = Math.sqrt(quietPowers.reduce((a, b) => a + (b - mean) ** 2, 0) / quietPowers.length);
    // And steady frame to frame: a voice's pitch moves across bins, so its bin power flickers; a bed does not.
    const steady = mean > 0 && sd / mean <= DRONE_MAX_CV;
    if (quietLevel > 0 && loudLevel / quietLevel <= DRONE_LEVEL_RATIO && steady) return true;
  }
  return false;
}

/** Loud-half over quiet-half power at the peak bin. A bed stays near 1; a voice's harmonic grows far above. */
const DRONE_LEVEL_RATIO = 4;
/** Coefficient of variation of the peak bin's power across the quiet frames. */
const DRONE_MAX_CV = 0.35;

function median(xs: readonly number[]): number {
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[mid] ?? 0) : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

export interface SampleMetrics {
  durationMs: number;
  activeSpeechMs: number;
  speechRatio: number;
  rmsDbfs: number;
  peakDbfs: number;
  clipRatio: number;
  dcOffset: number;
  snrDb: number;
  longestSilenceMs: number;
  sampleRate: number;
}

export function analyseSpeech(wav: WavInfo): SampleMetrics {
  const { samples, sampleRate } = wav;
  const frameLen = Math.max(1, Math.round((sampleRate * FRAME_MS) / 1000));
  const hopLen = Math.max(1, Math.round((sampleRate * HOP_MS) / 1000));
  const durationMs = wav.durationMs;

  let sumSq = 0;
  let peak = 0;
  let clips = 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const x = samples[i] ?? 0;
    sumSq += x * x;
    sum += x;
    const ax = Math.abs(x);
    if (ax > peak) {
      peak = ax;
    }
    if (ax >= 0.999) {
      clips += 1;
    }
  }

  const n = samples.length || 1;
  const rms = Math.sqrt(sumSq / n);
  const dcOffset = sum / n;
  const clipRatio = clips / n;

  const frameEnergies: number[] = [];
  const activeFlags: boolean[] = [];
  for (let start = 0; start + frameLen <= samples.length; start += hopLen) {
    let e = 0;
    for (let i = start; i < start + frameLen; i += 1) {
      const x = samples[i] ?? 0;
      e += x * x;
    }
    const rmsFrame = Math.sqrt(e / frameLen);
    frameEnergies.push(rmsFrame);
    activeFlags.push(false);
  }

  if (frameEnergies.length === 0) {
    return {
      durationMs: round2(durationMs),
      activeSpeechMs: 0,
      speechRatio: 0,
      rmsDbfs: round2(linToDbfs(rms)),
      peakDbfs: round2(linToDbfs(peak)),
      clipRatio: round2(clipRatio),
      dcOffset: round2(dcOffset),
      snrDb: SILENCE_DB,
      longestSilenceMs: round2(durationMs),
      sampleRate,
    };
  }

  const sorted = [...frameEnergies].sort((a, b) => a - b);
  const p10 = sorted[Math.max(0, Math.floor(sorted.length * 0.1))] ?? 0;
  const p50 = sorted[Math.floor(sorted.length * 0.5)] ?? p10;
  const p90 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9))] ?? p50;
  const lowDynamic = p90 / (p10 + 1e-12) < 2.5;
  const thresh = lowDynamic && rms > 1e-4 ? p10 * 0.5 : Math.max(p10 + 0.25 * (p50 - p10), rms * 0.08, 1e-6);

  let activeFrames = 0;
  let activeEnergySum = 0;
  for (let i = 0; i < frameEnergies.length; i += 1) {
    const e = frameEnergies[i] ?? 0;
    const active = lowDynamic && rms > 1e-4 ? e >= p10 * 0.25 : e > thresh;
    if (active) {
      activeFlags[i] = true;
      activeFrames += 1;
      activeEnergySum += e * e;
    }
  }

  const noiseFloor = p10;

  const activeSpeechMs = (activeFrames * hopLen * 1000) / sampleRate;
  const speechRatio = durationMs > 0 ? activeSpeechMs / durationMs : 0;

  const meanActiveRms =
    activeFrames > 0 ? Math.sqrt(activeEnergySum / activeFrames) : rms;
  const noiseCount = Math.max(1, Math.floor(sorted.length * 0.15));
  let noiseRms = Math.sqrt(sorted.slice(0, noiseCount).reduce((a, e) => a + e * e, 0) / noiseCount);
  if (sustainedBed(sorted, samples, sampleRate) || (!lowDynamic && droneBed(samples, sampleRate))) {
    // A chord or a drone that never drops out is the noise. Do not cap it.
    noiseRms = Math.max(noiseRms, rms * 0.4);
  } else if (lowDynamic) {
    // A steady tone has no pause to measure. The quiet frames are the tone, not a bed.
    noiseRms = Math.min(noiseRms, rms * 0.05);
  }
  const snrLin = meanActiveRms / Math.max(noiseRms, 1e-9);
  const snrDb = 20 * Math.log10(Math.max(snrLin, 1e-9));

  let longestSilenceMs = 0;
  let run = 0;
  for (const active of activeFlags) {
    if (active) {
      if (run > longestSilenceMs) {
        longestSilenceMs = run;
      }
      run = 0;
    } else {
      run += HOP_MS;
    }
  }
  if (run > longestSilenceMs) {
    longestSilenceMs = run;
  }

  return {
    durationMs: round2(durationMs),
    activeSpeechMs: round2(activeSpeechMs),
    speechRatio: round2(speechRatio),
    rmsDbfs: round2(linToDbfs(rms)),
    peakDbfs: round2(linToDbfs(peak)),
    clipRatio: round2(clipRatio),
    dcOffset: round2(dcOffset),
    snrDb: round2(snrDb),
    longestSilenceMs: round2(longestSilenceMs),
    sampleRate,
  };
}

export type SamplePurpose = "clone" | "stt";

/** Telephone band. The database allows this rate. Wideband starts at 16 kHz. */
export const PHONE_MIN_SAMPLE_RATE = 8_000;
export const WIDEBAND_MIN_SAMPLE_RATE = 16_000;

export function isBandLimitedSampleRate(sampleRate: number): boolean {
  return sampleRate >= PHONE_MIN_SAMPLE_RATE && sampleRate < WIDEBAND_MIN_SAMPLE_RATE;
}

export type SampleIssue =
  | "too_short"
  | "too_little_speech"
  | "too_quiet"
  | "too_loud"
  | "clipping"
  | "noisy"
  | "dc_offset"
  | "long_silence"
  | "low_sample_rate"
  | "band_limited";

export interface SampleVerdict {
  verdict: "accept" | "warn" | "reject";
  reasons: SampleIssue[];
}

export interface SampleThresholds {
  minActiveSpeechMsAccept: number;
  minActiveSpeechMsReject: number;
  minSpeechRatio: number;
  rmsMinDbfs: number;
  rmsMaxDbfs: number;
  rmsRejectBelowDbfs: number;
  peakWarnDbfs: number;
  clipRejectRatio: number;
  clipWarnRatio: number;
  snrAcceptDb: number;
  snrWarnDb: number;
  minSampleRate: number;
  preferredSampleRate: number;
  maxDcOffset: number;
  maxLongestSilenceMs: number;
}

/** Clone enrolment: enough clean speech for a stable speaker embedding. */
export const CLONE_THRESHOLDS: SampleThresholds = {
  minActiveSpeechMsAccept: MIN_SAMPLE_SPEECH_MS,
  minActiveSpeechMsReject: MIN_SAMPLE_SPEECH_MS,
  minSpeechRatio: 0.5,
  rmsMinDbfs: -35,
  rmsMaxDbfs: -12,
  rmsRejectBelowDbfs: -45,
  peakWarnDbfs: -0.5,
  clipRejectRatio: 0.01,
  clipWarnRatio: 0.001,
  snrAcceptDb: 20,
  snrWarnDb: 12,
  minSampleRate: PHONE_MIN_SAMPLE_RATE,
  preferredSampleRate: 22_050,
  maxDcOffset: 0.02,
  maxLongestSilenceMs: 5000,
};

/** STT pass-through: only reject unusable clips. */
export const STT_THRESHOLDS: SampleThresholds = {
  minActiveSpeechMsAccept: 300,
  minActiveSpeechMsReject: 300,
  minSpeechRatio: 0,
  rmsMinDbfs: -55,
  rmsMaxDbfs: 0,
  rmsRejectBelowDbfs: -55,
  peakWarnDbfs: 0,
  clipRejectRatio: 1,
  clipWarnRatio: 1,
  snrAcceptDb: 3,
  snrWarnDb: 3,
  minSampleRate: 8000,
  preferredSampleRate: 8000,
  maxDcOffset: 1,
  maxLongestSilenceMs: 1_000_000,
};

function worstVerdict(current: SampleVerdict["verdict"], next: SampleVerdict["verdict"]): SampleVerdict["verdict"] {
  const rank = { accept: 0, warn: 1, reject: 2 };
  return rank[next] > rank[current] ? next : current;
}

export function judgeSample(m: SampleMetrics, purpose: SamplePurpose): SampleVerdict {
  const t = purpose === "clone" ? CLONE_THRESHOLDS : STT_THRESHOLDS;
  const reasons: SampleIssue[] = [];
  let verdict: SampleVerdict["verdict"] = "accept";

  if (purpose === "clone") {
    if (m.activeSpeechMs < t.minActiveSpeechMsReject) {
      reasons.push("too_little_speech");
      verdict = "reject";
    } else if (m.activeSpeechMs < t.minActiveSpeechMsAccept) {
      reasons.push("too_little_speech");
      verdict = worstVerdict(verdict, "warn");
    }
    if (m.speechRatio < t.minSpeechRatio) {
      reasons.push("too_little_speech");
      verdict = worstVerdict(verdict, "warn");
    }
    if (m.rmsDbfs < t.rmsRejectBelowDbfs) {
      reasons.push("too_quiet");
      verdict = "reject";
    } else if (m.rmsDbfs < t.rmsMinDbfs) {
      reasons.push("too_quiet");
      verdict = worstVerdict(verdict, "warn");
    } else if (m.rmsDbfs > t.rmsMaxDbfs) {
      reasons.push("too_loud");
      verdict = worstVerdict(verdict, "warn");
    }
    if (m.peakDbfs >= t.peakWarnDbfs) {
      reasons.push("too_loud");
      verdict = worstVerdict(verdict, "warn");
    }
    if (m.clipRatio > t.clipRejectRatio) {
      reasons.push("clipping");
      verdict = "reject";
    } else if (m.clipRatio > t.clipWarnRatio) {
      reasons.push("clipping");
      verdict = worstVerdict(verdict, "warn");
    }
    if (m.snrDb < t.snrWarnDb) {
      reasons.push("noisy");
      verdict = "reject";
    } else if (m.snrDb < t.snrAcceptDb) {
      reasons.push("noisy");
      verdict = worstVerdict(verdict, "warn");
    }
    if (m.sampleRate < t.minSampleRate) {
      reasons.push("low_sample_rate");
      verdict = "reject";
    } else if (isBandLimitedSampleRate(m.sampleRate)) {
      reasons.push("band_limited");
      verdict = worstVerdict(verdict, "warn");
    } else if (m.sampleRate < t.preferredSampleRate) {
      reasons.push("low_sample_rate");
      verdict = worstVerdict(verdict, "warn");
    }
    if (Math.abs(m.dcOffset) > t.maxDcOffset) {
      reasons.push("dc_offset");
      verdict = worstVerdict(verdict, "warn");
    }
    if (m.longestSilenceMs > t.maxLongestSilenceMs) {
      reasons.push("long_silence");
      verdict = worstVerdict(verdict, "warn");
    }
  } else {
    if (m.activeSpeechMs < t.minActiveSpeechMsReject) {
      reasons.push("too_little_speech");
      verdict = "reject";
    }
    if (m.rmsDbfs < t.rmsRejectBelowDbfs) {
      reasons.push("too_quiet");
      verdict = "reject";
    }
    if (m.snrDb < t.snrAcceptDb) {
      reasons.push("noisy");
      verdict = "reject";
    }
  }

  return { verdict, reasons: [...new Set(reasons)] };
}