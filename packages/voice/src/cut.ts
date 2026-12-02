import { createHash } from "node:crypto";
import { encodeWav } from "./audio/wav";
import { SPEAKER_SIMILARITY_FLOOR, type SpeakerVerifier } from "./speaker";

/** Training cut length. */
export const CUT_MIN_MS = 60_000;
export const CUT_MAX_MS = 120_000;
/**
 * Held-out audio for the speaker check (ADR 0011 amendment 2026-12-02). The top of the documented 35–77 s stable hold,
 * so the length-matched floor has enough windows for probe lines up to about 3 s.
 */
export const HELD_OUT_MIN_MS = 77_000;
export const SPEAKER_WINDOW_MS = 2_000;
/** A take shorter than one speaker window cannot be checked. */
export const MIN_SAMPLE_SPEECH_MS = SPEAKER_WINDOW_MS;
/** Clean speech the cut keeps, plus the speech it holds out. About two and a half minutes in total. */
export const MIN_CLONE_SPEECH_MS = CUT_MIN_MS + HELD_OUT_MIN_MS;

/**
 * Held-out audio may use an accept, or a warn whose only reason is `low_sample_rate`.
 * A phone-band warn cannot be the reference. A missing verdict stays eligible, as before.
 */
export function referenceClean(verdict: string | undefined, reasons: readonly string[] = []): boolean {
  if (verdict === "reject") return false;
  if (verdict !== "warn") return true;
  return reasons.length > 0 && reasons.every((reason) => reason === "low_sample_rate");
}

export interface SpeakerSpan {
  speaker: string;
  startMs: number;
  endMs: number;
}

export interface CutCandidate {
  id: string;
  sampleRate: number;
  snrDb: number;
  bandLimited: boolean;
  /** Accept, or a 16 kHz warn whose only reason is low_sample_rate. Other warns can fill the cut. They do not count as held-out. */
  clean: boolean;
  samples: Float32Array;
  speakers?: readonly SpeakerSpan[];
}

export interface CutSpan {
  sampleId: string;
  startMs: number;
  endMs: number;
}

export interface HeldOutPiece {
  sampleId: string;
  startMs: number;
  endMs: number;
  samples: Float32Array;
  sampleRate: number;
}

/**
 * Which recordings the held-out audio came from, relative to the training cut.
 * `different_recording`: every held-out span is from a file the cut does not use (preferred).
 * `mixed`: some from other files, some from a file the cut uses.
 * `same_recording`: all held-out audio is from files the cut uses, after the cut's own spans.
 * `none`: no held-out audio.
 */
export type HeldOutSource = "different_recording" | "mixed" | "same_recording" | "none";

export interface CleanCut {
  spans: CutSpan[];
  totalMs: number;
  samples: Float32Array;
  sampleRate: number;
  /** SHA-256 of the WAV sent to the cloner. This is the audio before playback loudness. */
  sha256: string;
  wav: Uint8Array;
  verification: "verified" | "unverified";
  bandLimited: boolean;
  heldOut: HeldOutPiece[];
  heldOutMs: number;
  heldOutSource: HeldOutSource;
}

function durationMs(samples: Float32Array, sampleRate: number): number {
  if (sampleRate <= 0) return 0;
  return Math.round((samples.length / sampleRate) * 1000);
}

function sliceMs(samples: Float32Array, sampleRate: number, startMs: number, endMs: number): Float32Array {
  const start = Math.max(0, Math.round((startMs / 1000) * sampleRate));
  const end = Math.min(samples.length, Math.round((endMs / 1000) * sampleRate));
  if (end <= start) return new Float32Array(0);
  return samples.subarray(start, end);
}

function resample(input: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate || input.length === 0) return input;
  const n = Math.max(1, Math.round((input.length * toRate) / fromRate));
  const out = new Float32Array(n);
  const last = input.length - 1;
  for (let i = 0; i < n; i += 1) {
    const x = (i * fromRate) / toRate;
    const i0 = Math.min(last, Math.floor(x));
    const i1 = Math.min(last, i0 + 1);
    const t = x - i0;
    const a = input[i0] ?? 0;
    const b = input[i1] ?? 0;
    out[i] = a + (b - a) * t;
  }
  return out;
}

function fadeEdges(part: Float32Array, fade: number): Float32Array {
  const out = new Float32Array(part);
  const n = Math.min(fade, Math.floor(out.length / 2));
  for (let i = 0; i < n; i += 1) {
    const gain = (i + 1) / (n + 1);
    out[i] = (out[i] ?? 0) * gain;
    const end = out.length - 1 - i;
    out[end] = (out[end] ?? 0) * gain;
  }
  return out;
}

function fadeJoin(parts: readonly Float32Array[], sampleRate: number): Float32Array {
  const fade = Math.max(1, Math.round(sampleRate * 0.005));
  const faded = parts.map((part) => fadeEdges(part, fade));
  const total = faded.reduce((sum, part) => sum + part.length, 0);
  const out = new Float32Array(total);
  let offset = 0;
  for (const part of faded) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function rank(a: CutCandidate, b: CutCandidate): number {
  if (a.bandLimited !== b.bandLimited) return a.bandLimited ? 1 : -1;
  if (a.clean !== b.clean) return a.clean ? -1 : 1;
  if (a.snrDb !== b.snrDb) return b.snrDb - a.snrDb;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function dominantSpeaker(candidates: readonly CutCandidate[]): string | null {
  const totals = new Map<string, number>();
  for (const candidate of candidates) {
    for (const span of candidate.speakers ?? []) {
      const ms = Math.max(0, span.endMs - span.startMs);
      totals.set(span.speaker, (totals.get(span.speaker) ?? 0) + ms);
    }
  }
  let best: string | null = null;
  let bestMs = 0;
  for (const [speaker, ms] of totals) {
    if (ms > bestMs || (ms === bestMs && best !== null && speaker < best)) {
      best = speaker;
      bestMs = ms;
    }
  }
  return best;
}

interface Range {
  startMs: number;
  endMs: number;
}

function mergeRanges(ranges: readonly Range[]): Range[] {
  const sorted = [...ranges].filter((r) => r.endMs > r.startMs).sort((a, b) => a.startMs - b.startMs);
  const out: Range[] = [];
  for (const range of sorted) {
    const last = out[out.length - 1];
    if (last && range.startMs <= last.endMs) last.endMs = Math.max(last.endMs, range.endMs);
    else out.push({ startMs: range.startMs, endMs: range.endMs });
  }
  return out;
}

/** Ranges left after removing `used`. Used spans are already merged or may overlap; both are handled. */
function subtractRanges(ranges: readonly Range[], used: readonly Range[]): Range[] {
  let out: Range[] = ranges.map((r) => ({ ...r }));
  for (const u of mergeRanges(used)) {
    const next: Range[] = [];
    for (const r of out) {
      if (u.endMs <= r.startMs || u.startMs >= r.endMs) {
        next.push(r);
        continue;
      }
      if (u.startMs > r.startMs) next.push({ startMs: r.startMs, endMs: u.startMs });
      if (u.endMs < r.endMs) next.push({ startMs: u.endMs, endMs: r.endMs });
    }
    out = next;
  }
  return out.filter((r) => r.endMs - r.startMs >= 1);
}

function labelRanges(candidate: CutCandidate, speaker: string | null): Range[] {
  const full = durationMs(candidate.samples, candidate.sampleRate);
  const labels = candidate.speakers ?? [];
  if (!speaker || labels.length === 0) return full > 0 ? [{ startMs: 0, endMs: full }] : [];
  return mergeRanges(
    labels
      .filter((span) => span.speaker === speaker)
      .map((span) => ({ startMs: Math.max(0, span.startMs), endMs: Math.min(full, span.endMs) })),
  );
}

async function verifiedRanges(
  candidate: CutCandidate,
  verifier: SpeakerVerifier,
  anchor: Uint8Array,
): Promise<Range[]> {
  const full = durationMs(candidate.samples, candidate.sampleRate);
  const kept: Range[] = [];
  for (let start = 0; start + SPEAKER_WINDOW_MS <= full; start += SPEAKER_WINDOW_MS) {
    const end = start + SPEAKER_WINDOW_MS;
    const slice = sliceMs(candidate.samples, candidate.sampleRate, start, end);
    if (slice.length === 0) continue;
    const clip = encodeWav(slice, candidate.sampleRate);
    const score = await verifier.similarity([anchor], clip);
    if (score >= SPEAKER_SIMILARITY_FLOOR) kept.push({ startMs: start, endMs: end });
  }
  return mergeRanges(kept);
}

interface TakenSpan {
  candidate: CutCandidate;
  startMs: number;
  endMs: number;
}

/**
 * Fill the training cut first (60 s). Then reserve held-out audio (77 s), preferring clean recordings the cut does not use.
 * Only when those run out does held-out audio come from the cut's own files, after the cut's spans. Then the cut may
 * grow to 120 s from its own files' remaining audio. Held-out spans never overlap the cut.
 */
function allocateCut(
  sorted: readonly CutCandidate[],
  ranges: ReadonlyMap<string, Range[]>,
): { cut: TakenSpan[]; held: TakenSpan[]; cutMs: number; heldMs: number; heldSource: HeldOutSource } {
  const cut: TakenSpan[] = [];
  const held: TakenSpan[] = [];
  const used = new Map<string, Range[]>();
  const contributors = new Set<string>();
  let cutMs = 0;
  let heldMs = 0;

  const free = (candidate: CutCandidate): Range[] => subtractRanges(ranges.get(candidate.id) ?? [], used.get(candidate.id) ?? []);
  const record = (bucket: TakenSpan[], candidate: CutCandidate, startMs: number, endMs: number) => {
    bucket.push({ candidate, startMs, endMs });
    used.set(candidate.id, mergeRanges([...(used.get(candidate.id) ?? []), { startMs, endMs }]));
  };

  // Training cut: the first 60 s of passing audio, file by file.
  for (const candidate of sorted) {
    if (cutMs >= CUT_MIN_MS - 0.5) break;
    for (const range of free(candidate)) {
      const take = Math.min(range.endMs - range.startMs, CUT_MIN_MS - cutMs);
      if (take < 1) continue;
      record(cut, candidate, range.startMs, range.startMs + take);
      cutMs += take;
      contributors.add(candidate.id);
      if (cutMs >= CUT_MIN_MS - 0.5) break;
    }
  }

  const holdFrom = (accept: (candidate: CutCandidate) => boolean) => {
    for (const candidate of sorted) {
      if (heldMs >= HELD_OUT_MIN_MS - 0.5) break;
      if (!candidate.clean || !accept(candidate)) continue;
      for (const range of free(candidate)) {
        const take = Math.min(range.endMs - range.startMs, HELD_OUT_MIN_MS - heldMs);
        if (take < 1) continue;
        record(held, candidate, range.startMs, range.startMs + take);
        heldMs += take;
        if (heldMs >= HELD_OUT_MIN_MS - 0.5) break;
      }
    }
  };

  holdFrom((candidate) => !contributors.has(candidate.id));
  const fromOtherFiles = heldMs;
  holdFrom(() => true);

  // Extra training audio up to 120 s, from the cut's own files only.
  for (const candidate of sorted) {
    if (cutMs >= CUT_MAX_MS - 0.5) break;
    if (!contributors.has(candidate.id)) continue;
    for (const range of free(candidate)) {
      const take = Math.min(range.endMs - range.startMs, CUT_MAX_MS - cutMs);
      if (take < 1) continue;
      record(cut, candidate, range.startMs, range.startMs + take);
      cutMs += take;
      if (cutMs >= CUT_MAX_MS - 0.5) break;
    }
  }

  let heldSource: HeldOutSource = "none";
  if (heldMs > 0) {
    if (fromOtherFiles >= heldMs - 0.5) heldSource = "different_recording";
    else if (fromOtherFiles <= 0.5) heldSource = "same_recording";
    else heldSource = "mixed";
  }
  return { cut, held, cutMs, heldMs, heldSource };
}

/**
 * Propose 60–120 s of one speaker, and up to 77 s of held-out audio for the speaker check.
 * Wideband and clean audio come first, then higher SNR.
 * With a verifier, each 2 s window under the same-speaker floor is left out of the cut and out of the held-out audio.
 * Without a verifier, transcript speaker labels are used when they exist, and the cut is unverified.
 * Returns null when one speaker does not yield 60 s. A short held-out hold is reported in `heldOutMs`.
 */
export async function selectCleanCut(
  candidates: readonly CutCandidate[],
  verifier?: SpeakerVerifier,
): Promise<CleanCut | null> {
  const sorted = [...candidates].filter((c) => c.samples.length > 0 && c.sampleRate > 0).sort(rank);
  if (sorted.length === 0) return null;
  const anchor = sorted[0];
  if (!anchor) return null;
  const anchorWav = verifier ? encodeWav(anchor.samples, anchor.sampleRate) : null;
  const speaker = verifier ? null : dominantSpeaker(sorted);
  const ranges = new Map<string, Range[]>();
  for (const candidate of sorted) {
    const next =
      verifier && anchorWav
        ? await verifiedRanges(candidate, verifier, anchorWav)
        : labelRanges(candidate, speaker);
    ranges.set(candidate.id, next);
  }

  const allocated = allocateCut(sorted, ranges);
  const chosen = allocated.cut;
  const total = allocated.cutMs;
  if (total < CUT_MIN_MS) return null;

  const sampleRate = Math.max(...chosen.map((span) => span.candidate.sampleRate));
  const pieces: Float32Array[] = [];
  const spans: CutSpan[] = [];
  for (const span of chosen) {
    const slice = sliceMs(span.candidate.samples, span.candidate.sampleRate, span.startMs, span.endMs);
    pieces.push(resample(slice, span.candidate.sampleRate, sampleRate));
    spans.push({ sampleId: span.candidate.id, startMs: span.startMs, endMs: span.endMs });
  }
  const samples = fadeJoin(pieces, sampleRate);
  const wav = encodeWav(samples, sampleRate);
  const sha256 = createHash("sha256").update(wav).digest("hex");

  const heldOut: HeldOutPiece[] = [];
  let heldOutMs = 0;
  for (const span of allocated.held) {
    const slice = sliceMs(span.candidate.samples, span.candidate.sampleRate, span.startMs, span.endMs);
    if (slice.length === 0) continue;
    const ms = span.endMs - span.startMs;
    heldOut.push({
      sampleId: span.candidate.id,
      startMs: span.startMs,
      endMs: span.endMs,
      samples: slice,
      sampleRate: span.candidate.sampleRate,
    });
    heldOutMs += ms;
  }

  return {
    spans,
    totalMs: total,
    samples,
    sampleRate,
    sha256,
    wav,
    verification: verifier ? "verified" : "unverified",
    bandLimited: chosen.some((span) => span.candidate.bandLimited),
    heldOut,
    heldOutMs,
    heldOutSource: heldOutMs > 0 ? allocated.heldSource : "none",
  };
}
