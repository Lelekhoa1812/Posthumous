import { encodeWav, parseWav } from "./audio/wav";

const LIMITS = { minMs: 1, maxMs: 60 * 60 * 1000, minRate: 8000, maxRate: 96_000, maxChannels: 1 as const };

/** ECAPA refuses one embedding longer than 96 s. Reference audio is split into chunks of at most this length. */
export const REFERENCE_CHUNK_MS = 30_000;

/** Duration of a mono WAV in milliseconds, or null when it is not a WAV this package can read. */
export function wavDurationMs(bytes: Uint8Array): number | null {
  const parsed = parseWav(bytes, LIMITS);
  if (!parsed.ok) return null;
  return Math.round((parsed.wav.samples.length / parsed.wav.sampleRate) * 1000);
}

/**
 * Training reference for the speaker check: the clips the clone was built from, cut into chunks of at most 30 s.
 * Held-out audio is never part of this reference.
 */
export function trainingReferenceWavs(samples: Float32Array, sampleRate: number, chunkMs = REFERENCE_CHUNK_MS): Uint8Array[] {
  const per = Math.max(1, Math.round((chunkMs / 1000) * sampleRate));
  const out: Uint8Array[] = [];
  for (let start = 0; start < samples.length; start += per) {
    const part = samples.subarray(start, Math.min(samples.length, start + per));
    if (part.length >= Math.round(0.5 * sampleRate)) out.push(encodeWav(part, sampleRate));
  }
  return out;
}

/**
 * Held-out windows of exactly `lengthMs`, cut without overlap from each held-out piece (WAV bytes).
 * A remainder shorter than the window is dropped. The windows are never part of the training reference.
 */
export function heldOutWindowsOfLength(pieces: readonly Uint8Array[], lengthMs: number): Uint8Array[] {
  const windows: Uint8Array[] = [];
  for (const bytes of pieces) {
    const parsed = parseWav(bytes, LIMITS);
    if (!parsed.ok) continue;
    const { samples, sampleRate } = parsed.wav;
    const size = Math.round((lengthMs / 1000) * sampleRate);
    if (size < 1) continue;
    for (let start = 0; start + size <= samples.length; start += size) {
      windows.push(encodeWav(samples.subarray(start, start + size), sampleRate));
    }
  }
  return windows;
}

/** Score each held-out window of `lengthMs` against `reference`. The window is not in `reference`, so it does not score itself. */
export async function scoreHeldOutWindows(
  speaker: { similarity(reference: readonly Uint8Array[], clip: Uint8Array): Promise<number> },
  reference: readonly Uint8Array[],
  pieces: readonly Uint8Array[],
  lengthMs: number,
): Promise<number[]> {
  const scores: number[] = [];
  for (const window of heldOutWindowsOfLength(pieces, lengthMs)) {
    scores.push(await speaker.similarity(reference, window));
  }
  return scores;
}
