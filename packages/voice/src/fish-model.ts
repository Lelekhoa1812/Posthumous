import { FISH_PAID_MODEL, isFishMemorialModel, type FishMemorialModel } from "./providers/fish";

/**
 * One model's activation probe. `medianTotalMs` is the median time to synthesise one probe line (null when none was
 * measured). `likenessPass` is the speaker criterion for that model. `roundTripPass` is the all-probe round trip.
 */
export interface FishModelCandidate {
  model: string;
  medianTotalMs: number | null;
  likenessPass: boolean;
  roundTripPass: boolean;
}

/**
 * Picks the Fish model for one voice (ADR 0011 amendment 2026-12-02, per-voice model).
 * A candidate is eligible only when it is a memorial model, its round trip passed, its likeness passed and its speed was
 * measured. The fastest eligible model wins. A tie goes to the paid default. With no eligible candidate, the default wins.
 */
export function chooseFishModel(candidates: readonly FishModelCandidate[]): FishMemorialModel {
  let best: { model: FishMemorialModel; ms: number } | null = null;
  for (const candidate of candidates) {
    if (!isFishMemorialModel(candidate.model)) continue;
    if (candidate.roundTripPass !== true || candidate.likenessPass !== true) continue;
    const ms = candidate.medianTotalMs;
    if (typeof ms !== "number" || !Number.isFinite(ms)) continue;
    if (best === null || ms < best.ms || (ms === best.ms && candidate.model === FISH_PAID_MODEL)) {
      best = { model: candidate.model, ms };
    }
  }
  return best?.model ?? FISH_PAID_MODEL;
}

/** The model a replica speaks with. A replica that never recorded a choice uses the paid default. */
export function resolveFishModel(stored: string | null | undefined): string {
  return stored ?? FISH_PAID_MODEL;
}

/** Median of the measured times, or null when there are none. */
export function medianMs(values: readonly number[]): number | null {
  const xs = values.filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  if (xs.length === 0) return null;
  const mid = Math.floor(xs.length / 2);
  return xs.length % 2 === 1 ? (xs[mid] as number) : ((xs[mid - 1] as number) + (xs[mid] as number)) / 2;
}
