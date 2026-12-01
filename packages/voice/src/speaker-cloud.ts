import { parseWav } from "./audio/wav";
import type { SpeakerVerifier } from "./speaker";

const LIMITS = { minMs: 1, maxMs: 60 * 60 * 1000, minRate: 8000, maxRate: 96_000, maxChannels: 1 as const };

/**
 * One window per held-out recording.
 * A 2 s slice of these clips falls below the clip floor and must not set the pass mark.
 */
export function heldOutWindowWavs(reference: readonly Uint8Array[]): Uint8Array[] {
  const windows: Uint8Array[] = [];
  for (const bytes of reference) {
    if (parseWav(bytes, LIMITS).ok) windows.push(bytes);
  }
  return windows;
}

/** Score each held-out recording against `reference`. Probes use that same reference. */
export async function scoreGenuineHeldOutCloud(
  speaker: SpeakerVerifier,
  reference: readonly Uint8Array[],
): Promise<number[]> {
  const scores: number[] = [];
  for (const window of heldOutWindowWavs(reference)) {
    scores.push(await speaker.similarity(reference, window));
  }
  return scores;
}
