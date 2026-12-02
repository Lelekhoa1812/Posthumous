import { encodeWav, parseWav } from "./audio/wav";
import { normaliseLoudness, type LoudnessReading } from "./loudness";
import type { SpeechBoundary, SpeechChunk } from "./sentences";

function resampleLinear(input: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate || input.length === 0) return input;
  const n = Math.max(1, Math.round((input.length * toRate) / fromRate));
  const out = new Float32Array(n);
  const last = input.length - 1;
  for (let i = 0; i < n; i += 1) {
    const x = (i * fromRate) / toRate;
    const i0 = Math.min(last, Math.floor(x));
    const i1 = Math.min(last, i0 + 1);
    const t = x - i0;
    out[i] = (input[i0] ?? 0) + ((input[i1] ?? 0) - (input[i0] ?? 0)) * t;
  }
  return out;
}

function fadeEdges(part: Float32Array, fade: number): void {
  const n = Math.min(fade, Math.floor(part.length / 2));
  for (let i = 0; i < n; i += 1) {
    const gain = (i + 1) / (n + 1);
    part[i] = (part[i] ?? 0) * gain;
    const end = part.length - 1 - i;
    part[end] = (part[end] ?? 0) * gain;
  }
}

export interface PlaybackWav {
  bytes: Uint8Array;
  sampleRate: number;
  before: LoudnessReading;
  after: LoudnessReading;
}

/** Silence after a sentence end. A breath is a few hundred milliseconds. */
export const SENTENCE_GAP_MS = 300;
/** Silence after a clause mark (comma, colon, dash). */
export const CLAUSE_GAP_MS = 120;
/** A forced split inside a sentence has no silence. The two sides are joined by an equal-power crossfade of this length. */
export const SPLIT_CROSSFADE_MS = 10;

const GAP_MS: Record<SpeechBoundary, number> = { sentence: SENTENCE_GAP_MS, clause: CLAUSE_GAP_MS, split: 0 };

/** One playable piece of a line: whole sentences, rendered together, then the silence the player adds before the next. */
export type SpeechSegment = { chunks: SpeechChunk[]; gapAfterMs: number };

/**
 * Groups speech chunks into segments that can be played as soon as each is ready. A segment ends at a sentence
 * boundary; clause pauses and forced splits (crossfaded) stay inside one render. The player inserts `gapAfterMs`
 * of silence between segments, so the result sounds the same as one render of the whole line.
 */
export function speechSegments(chunks: readonly SpeechChunk[]): SpeechSegment[] {
  const segments: SpeechSegment[] = [];
  let current: SpeechChunk[] = [];
  for (const chunk of chunks) {
    current.push(chunk);
    if (chunk.after === "sentence" || chunk.after === null) {
      segments.push({ chunks: current, gapAfterMs: chunk.after === "sentence" ? SENTENCE_GAP_MS : 0 });
      current = [];
    }
  }
  if (current.length > 0) segments.push({ chunks: current, gapAfterMs: 0 });
  return segments;
}

/**
 * Join speech WAVs in PCM, set one loudness, and encode once.
 * `boundaries[i]` is the boundary between part i and part i+1, from `splitSpeechChunks`. A missing boundary is a sentence end.
 * Sentence ends get a 300 ms gap, clause marks 120 ms, and forced splits no gap but a 10 ms equal-power crossfade.
 * A join in the compressed domain clicks. This join does not.
 */
export function renderPlaybackWav(parts: readonly Uint8Array[], boundaries: readonly SpeechBoundary[] = []): PlaybackWav {
  const decoded: { samples: Float32Array; sampleRate: number }[] = [];
  for (const part of parts) {
    const parsed = parseWav(part, { minMs: 50, maxMs: 180_000, minRate: 8_000, maxRate: 96_000 });
    if (!parsed.ok) throw new Error(`playback wav: ${parsed.reason}`);
    decoded.push({ samples: parsed.wav.samples, sampleRate: parsed.wav.sampleRate });
  }
  const first = decoded[0];
  if (!first) throw new Error("playback wav: empty");
  const sampleRate = first.sampleRate;
  const fade = Math.max(1, Math.round(sampleRate * 0.005));
  const pieces = decoded.map((part) => {
    const samples = resampleLinear(part.samples, part.sampleRate, sampleRate);
    const copy = new Float32Array(samples);
    fadeEdges(copy, fade);
    return copy;
  });
  const crossfade = Math.max(1, Math.round((SPLIT_CROSSFADE_MS / 1000) * sampleRate));

  // Layout: where each piece starts. A split overlaps the previous piece by the crossfade (bounded by both lengths).
  const starts: number[] = [];
  const overlaps: number[] = [];
  let length = 0;
  for (let index = 0; index < pieces.length; index += 1) {
    const piece = pieces[index] ?? new Float32Array(0);
    if (index === 0) {
      starts.push(0);
      overlaps.push(0);
    } else {
      const kind: SpeechBoundary = boundaries[index - 1] ?? "sentence";
      const prev = pieces[index - 1] ?? new Float32Array(0);
      if (kind === "split") {
        const overlap = Math.min(crossfade, prev.length, piece.length);
        overlaps.push(overlap);
        starts.push(length - overlap);
      } else {
        overlaps.push(0);
        starts.push(length + Math.round((GAP_MS[kind] / 1000) * sampleRate));
      }
    }
    length = (starts[index] ?? 0) + piece.length;
  }
  const joined = new Float32Array(length);
  for (let index = 0; index < pieces.length; index += 1) {
    const piece = pieces[index];
    if (!piece) continue;
    const start = starts[index] ?? 0;
    const overlap = overlaps[index] ?? 0;
    for (let k = 0; k < piece.length; k += 1) {
      const value = piece[k] ?? 0;
      if (k < overlap) {
        // Equal-power crossfade: the outgoing tail fades with cos, the incoming head with sin.
        const t = (k + 0.5) / overlap;
        const out = joined[start + k] ?? 0;
        joined[start + k] = out * Math.cos((Math.PI / 2) * t) + value * Math.sin((Math.PI / 2) * t);
      } else {
        joined[start + k] = value;
      }
    }
  }
  const level = normaliseLoudness(joined, sampleRate);
  return {
    bytes: encodeWav(level.samples, sampleRate),
    sampleRate,
    before: level.before,
    after: level.after,
  };
}
