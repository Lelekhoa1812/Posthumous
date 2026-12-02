import { addSecrets, keyFingerprint } from "@posthumous/router";

export type SpeechProvider = "elevenlabs" | "fish_audio" | "minimax";

export interface SpeechKey {
  provider: SpeechProvider;
  slot: number;
  fp: string;
  secret: string;
}

const ENV_PREFIX: Record<SpeechProvider, string> = {
  elevenlabs: "ELEVENLABS_API_KEY",
  fish_audio: "FISH_AUDIO_API_KEY",
  minimax: "MINIMAX_API_KEY",
};

export function envPrefix(provider: SpeechProvider): string {
  return ENV_PREFIX[provider];
}

export function loadSpeechKeys(
  provider: SpeechProvider,
  env: Record<string, string | undefined> = process.env,
): SpeechKey[] {
  const prefix = ENV_PREFIX[provider];
  const seen = new Set<string>();
  const out: SpeechKey[] = [];
  for (let slot = 1; slot <= 9; slot++) {
    const secret = env[`${prefix}_${slot}`]?.trim();
    if (!secret || seen.has(secret)) continue;
    seen.add(secret);
    out.push({ provider, slot, fp: keyFingerprint(secret), secret });
  }
  // MiniMax also accepts one unnumbered key, MINIMAX_API_KEY. It takes slot 0, outside the 1-9 pool numbering.
  const single = provider === "minimax" ? env.MINIMAX_API_KEY?.trim() : undefined;
  if (single && !seen.has(single)) {
    seen.add(single);
    out.push({ provider, slot: 0, fp: keyFingerprint(single), secret: single });
  }
  addSecrets(out.map((k) => k.secret));
  return out;
}

/**
 * Slots that may speak for a memorial. A blank or missing list allows no key.
 * Keys outside the list stay available to the bench.
 */
export function memorialSlots(raw: string | undefined): ReadonlySet<number> {
  if (!raw?.trim()) return new Set();
  const slots = new Set<number>();
  for (const part of raw.split(/[,\s]+/)) {
    const n = Number(part);
    if (Number.isInteger(n) && n >= 1 && n <= 9) slots.add(n);
  }
  return slots;
}

export function isMemorialSlot(slot: number, raw: string | undefined): boolean {
  return memorialSlots(raw).has(slot);
}

/** Slots reserved for one feature, as a comma list of slot numbers (e.g. "1,2,3"). */
export function slotFilter(raw: string | undefined): ((k: SpeechKey) => boolean) | null {
  if (!raw?.trim()) return null;
  const slots = new Set(
    raw
      .split(/[,\s]+/)
      .map((s) => Number(s))
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= 9),
  );
  return (k) => slots.has(k.slot);
}
