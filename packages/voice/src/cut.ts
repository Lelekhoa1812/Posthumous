import { createHash } from "node:crypto";
import { encodeWav } from "./audio/wav";
import { SPEAKER_SIMILARITY_FLOOR, type SpeakerVerifier } from "./speaker";

/** Training cut length. Extra clean audio stays out for the speaker check. */
export const CUT_MIN_MS = 60_000;
export const CUT_MAX_MS = 120_000;
export const HELD_OUT_MIN_MS = 20_000;
export const SPEAKER_WINDOW_MS = 2_000;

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
  /** An accepted take with no warn. Warn audio can fill the cut. It does not count as held-out. */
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

function uncovered(fullMs: number, spans: readonly Range[]): Range[] {
  const covered = mergeRanges(spans);
  const out: Range[] = [];
  let cursor = 0;
  for (const span of covered) {
    if (span.startMs > cursor) out.push({ startMs: cursor, endMs: span.startMs });
    cursor = Math.max(cursor, span.endMs);
  }
  if (cursor < fullMs) out.push({ startMs: cursor, endMs: fullMs });
  return out.filter((range) => range.endMs - range.startMs >= 1);
}

/**
 * Propose 60–120 s of one speaker.
 * Wideband and clean audio come first, then higher SNR.
 * With a verifier, each 2 s window under the same-speaker floor is left out.
 * Without a verifier, transcript speaker labels are used when they exist, and the cut is unverified.
 * Returns null when one speaker does not yield 60 s.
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

  const chosen: { candidate: CutCandidate; startMs: number; endMs: number }[] = [];
  let total = 0;
  for (const candidate of sorted) {
    if (total >= CUT_MIN_MS) break;
    for (const range of ranges.get(candidate.id) ?? []) {
      const room = CUT_MAX_MS - total;
      if (room <= 0) break;
      const len = range.endMs - range.startMs;
      const take = Math.min(len, room);
      if (take < 1) continue;
      chosen.push({ candidate, startMs: range.startMs, endMs: range.startMs + take });
      total += take;
      if (total >= CUT_MAX_MS) break;
    }
  }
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
  for (const candidate of sorted) {
    if (!candidate.clean) continue;
    const used = chosen
      .filter((span) => span.candidate.id === candidate.id)
      .map((span) => ({ startMs: span.startMs, endMs: span.endMs }));
    for (const gap of uncovered(durationMs(candidate.samples, candidate.sampleRate), used)) {
      const slice = sliceMs(candidate.samples, candidate.sampleRate, gap.startMs, gap.endMs);
      if (slice.length === 0) continue;
      const ms = gap.endMs - gap.startMs;
      heldOut.push({
        sampleId: candidate.id,
        startMs: gap.startMs,
        endMs: gap.endMs,
        samples: slice,
        sampleRate: candidate.sampleRate,
      });
      heldOutMs += ms;
    }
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
  };
}
