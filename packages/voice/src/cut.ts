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
/**
 * Vietnamese probe lines run about 4 to 7.5 s, not the 3 s the 77 s hold was sized for. Windows are cut without overlap, and the
 * remainder of each held-out piece is dropped, so 77 s gave only 11 windows of the longest line, under the 25 the floor needs, and
 * the speaker check could never be measured. A 165 s hold gave 22 windows from 15 s takes (two windows lost to remainders per piece).
 * 200 s gives 26 from 15 s pieces, and more from longer files. The floor and the 25-window minimum are unchanged (owner decision,
 * 2026-12-20; the exact length was set from the measured window count).
 */
export const HELD_OUT_MIN_MS_VI = 200_000;
/** Held-out audio the speaker check needs for the languages a voice will speak. */
export function heldOutMinMsFor(languages: readonly string[]): number {
  return languages.includes("vi") ? HELD_OUT_MIN_MS_VI : HELD_OUT_MIN_MS;
}
/** Clean speech needed to build a voice that speaks these languages: the training cut plus the held-out hold. */
export function minCloneSpeechMsFor(languages: readonly string[]): number {
  return CUT_MIN_MS + heldOutMinMsFor(languages);
}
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
  /** The transcript label the keeper confirmed as the person in this file. Labels are per file, never global. */
  subjectSpeaker?: string | null;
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

/** A second label this small (share and length) is diarization noise in a one-speaker file: a cough, a crosstalk word. */
const MINOR_SPEAKER_SHARE = 0.05;
const MINOR_SPEAKER_MAX_MS = 3_000;
/** The anchor needs enough of the person's speech to stand for them. */
const ANCHOR_MIN_MS = 4_000;
const ANCHOR_MAX_MS = 30_000;

function intersectRanges(a: readonly Range[], b: readonly Range[]): Range[] {
  const out: Range[] = [];
  for (const left of mergeRanges(a)) {
    for (const right of mergeRanges(b)) {
      const startMs = Math.max(left.startMs, right.startMs);
      const endMs = Math.min(left.endMs, right.endMs);
      if (endMs > startMs) out.push({ startMs, endMs });
    }
  }
  return mergeRanges(out);
}

/**
 * The parts of one file that may be the person (critique V3-2). A file with no labels, or with one real speaker and
 * minor noise labels, is the person's own recording. A file with two real speakers yields only the keeper-chosen
 * label, and nothing when none is chosen: the cleanest audio may be the interviewer, and nothing else would notice.
 * Returns null for a multi-speaker file without a choice.
 */
export function subjectRanges(candidate: CutCandidate): Range[] | null {
  const full = durationMs(candidate.samples, candidate.sampleRate);
  if (full <= 0) return [];
  const labels = (candidate.speakers ?? []).map((span) => ({
    speaker: span.speaker,
    startMs: Math.max(0, span.startMs),
    endMs: Math.min(full, span.endMs),
  }));
  if (labels.length === 0) return [{ startMs: 0, endMs: full }];
  if (candidate.subjectSpeaker) return mergeRanges(labels.filter((span) => span.speaker === candidate.subjectSpeaker));
  const top = soleSpeaker(labels);
  if (top === null) return null;
  return subtractRanges([{ startMs: 0, endMs: full }], labels.filter((span) => span.speaker !== top));
}

/**
 * The one real speaker in a file's labels, or null when two or more voices each carry real speech.
 * Labels from one file only. An empty label list has no named speaker and is not multi-speaker.
 */
function soleSpeaker(labels: readonly SpeakerSpan[]): string | null {
  const totals = new Map<string, number>();
  for (const span of labels) totals.set(span.speaker, (totals.get(span.speaker) ?? 0) + Math.max(0, span.endMs - span.startMs));
  const ordered = [...totals.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const top = ordered[0];
  if (!top) return null;
  const labelled = ordered.reduce((sum, [, ms]) => sum + ms, 0);
  const minor = labelled - top[1];
  return minor > MINOR_SPEAKER_MAX_MS || minor > labelled * MINOR_SPEAKER_SHARE ? null : top[0];
}

/** True when the keeper must say which voice is the person before this file can shape the voice. Labels only. */
export function needsSubjectChoice(speakers: readonly SpeakerSpan[] | undefined): boolean {
  return (speakers?.length ?? 0) > 0 && soleSpeaker(speakers ?? []) === null;
}

/** Why no cut can be made from the person's own speech, when the reason is an unconfirmed speaker. */
export function cutRefusal(candidates: readonly CutCandidate[]): "subject_speaker_unchosen" | null {
  return candidates.some((candidate) => candidate.samples.length > 0 && subjectRanges(candidate) === null)
    ? "subject_speaker_unchosen"
    : null;
}

function anchorClip(candidate: CutCandidate, ranges: readonly Range[]): Float32Array {
  const parts: Float32Array[] = [];
  let taken = 0;
  for (const range of ranges) {
    if (taken >= ANCHOR_MAX_MS) break;
    const take = Math.min(range.endMs - range.startMs, ANCHOR_MAX_MS - taken);
    parts.push(sliceMs(candidate.samples, candidate.sampleRate, range.startMs, range.startMs + take));
    taken += take;
  }
  return fadeJoin(parts, candidate.sampleRate);
}

function totalMs(ranges: readonly Range[]): number {
  return ranges.reduce((sum, range) => sum + (range.endMs - range.startMs), 0);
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
  heldOutMinMs: number,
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
      if (heldMs >= heldOutMinMs - 0.5) break;
      if (!candidate.clean || !accept(candidate)) continue;
      for (const range of free(candidate)) {
        const take = Math.min(range.endMs - range.startMs, heldOutMinMs - heldMs);
        if (take < 1) continue;
        record(held, candidate, range.startMs, range.startMs + take);
        heldMs += take;
        if (heldMs >= heldOutMinMs - 0.5) break;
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
 * Propose 60–120 s of one speaker, and up to `options.heldOutMinMs` (77 s by default) of held-out audio for the speaker check.
 * Wideband and clean audio come first, then higher SNR.
 * With a verifier, each 2 s window under the same-speaker floor is left out of the cut and out of the held-out audio.
 * Only the person's own speech is used (`subjectRanges`). Without a verifier the cut is unverified.
 * Returns null when one speaker does not yield 60 s. A short held-out hold is reported in `heldOutMs`.
 */
export async function selectCleanCut(
  candidates: readonly CutCandidate[],
  verifier?: SpeakerVerifier,
  options: { heldOutMinMs?: number } = {},
): Promise<CleanCut | null> {
  const sorted = [...candidates].filter((c) => c.samples.length > 0 && c.sampleRate > 0).sort(rank);
  if (sorted.length === 0) return null;
  const scoped = new Map<string, Range[]>();
  for (const candidate of sorted) scoped.set(candidate.id, subjectRanges(candidate) ?? []);
  // The anchor is the person's own speech in the best file that has enough of it, never a whole file.
  const anchor = sorted.find((candidate) => totalMs(scoped.get(candidate.id) ?? []) >= ANCHOR_MIN_MS);
  if (!anchor) return null;
  const anchorWav = verifier ? encodeWav(anchorClip(anchor, scoped.get(anchor.id) ?? []), anchor.sampleRate) : null;
  const ranges = new Map<string, Range[]>();
  for (const candidate of sorted) {
    const own = scoped.get(candidate.id) ?? [];
    if (own.length === 0) {
      ranges.set(candidate.id, []);
      continue;
    }
    ranges.set(
      candidate.id,
      verifier && anchorWav ? intersectRanges(await verifiedRanges(candidate, verifier, anchorWav), own) : own,
    );
  }

  const allocated = allocateCut(sorted, ranges, options.heldOutMinMs ?? HELD_OUT_MIN_MS);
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
