import { encodeWav, parseWav } from "./audio/wav";
import { normaliseLoudness, type LoudnessReading } from "./loudness";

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

/** Silence between joined sentences. A breath is a few hundred milliseconds. */
export const SENTENCE_GAP_MS = 250;

/**
 * Join sentence WAVs in PCM, set one loudness, and encode once.
 * A join in the compressed domain clicks. This join does not.
 */
export function renderPlaybackWav(parts: readonly Uint8Array[]): PlaybackWav {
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
  const gap = Math.round((SENTENCE_GAP_MS / 1000) * sampleRate);
  const pieces = decoded.map((part) => {
    const samples = resampleLinear(part.samples, part.sampleRate, sampleRate);
    const copy = new Float32Array(samples);
    fadeEdges(copy, fade);
    return copy;
  });
  const gaps = Math.max(0, pieces.length - 1);
  const total = pieces.reduce((sum, part) => sum + part.length, 0) + gap * gaps;
  const joined = new Float32Array(total);
  let offset = 0;
  for (let index = 0; index < pieces.length; index += 1) {
    const piece = pieces[index];
    if (!piece) continue;
    if (index > 0) offset += gap;
    joined.set(piece, offset);
    offset += piece.length;
  }
  const level = normaliseLoudness(joined, sampleRate);
  return {
    bytes: encodeWav(level.samples, sampleRate),
    sampleRate,
    before: level.before,
    after: level.after,
  };
}
