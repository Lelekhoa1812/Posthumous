import { VoiceError } from "./errors.js";
import type { SpeechKey, SpeechProvider } from "./keys.js";
import type { KeyScope, KeyStateStore } from "./state.js";

export type SpeechFeature = "stt_batch" | "stt_realtime" | "tts" | "voice_clone" | "voice_delete" | "capability";
export type UnitKind = "audio_seconds" | "characters" | "credits" | "requests";
export type UsageStatus = "OK" | "ERROR" | "QUOTA" | "RATE_LIMITED" | "AUTH";

/** Mirrors a `speech_usage` row: metadata only. */
export interface UsageEvent {
  provider: SpeechProvider;
  keyFp: string;
  feature: SpeechFeature;
  units: number;
  unitKind: UnitKind;
  status: UsageStatus;
  requestId: string | null;
}

export interface UsageSink {
  record(e: UsageEvent): Promise<void>;
}

export interface PoolDeps {
  state: KeyStateStore;
  usage: UsageSink;
  now?: () => number;
  random?: () => number;
}

export const COOL_SECONDS = {
  rate: 20,
  transient: 15,
  quota: 6 * 3600,
  auth: 3600,
  capability: 24 * 3600,
} as const;

/** Errors caused by the input, not the key: never fail over, never cool the key. */
const INPUT_ERRORS = new Set(["invalid_audio", "invalid_request", "not_found", "schema", "wrong_language"]);

function statusOf(e: VoiceError): UsageStatus {
  if (e.code === "quota") return "QUOTA";
  if (e.code === "rate_limited") return "RATE_LIMITED";
  if (e.code === "auth") return "AUTH";
  return "ERROR";
}

async function coolFor(deps: PoolDeps, key: SpeechKey, scope: KeyScope, e: VoiceError): Promise<void> {
  const now = (deps.now ?? Date.now)();
  const secs =
    e.code === "rate_limited"
      ? Math.min(600, e.retryAfterS ?? COOL_SECONDS.rate)
      : e.code === "quota"
        ? COOL_SECONDS.quota
        : e.code === "auth"
          ? COOL_SECONDS.auth
          : e.code === "capability"
            ? COOL_SECONDS.capability
            : COOL_SECONDS.transient;
  await deps.state.cool(key.provider, key.fp, e.code === "auth" ? "all" : scope, now + secs * 1000);
}

export interface PoolCall<T> {
  keys: SpeechKey[];
  scope: KeyScope;
  feature: SpeechFeature;
  units: number;
  unitKind: UnitKind;
  maxInflight: number;
  /** Keep the caller's key order (e.g. least-loaded first) instead of shuffling. */
  preserveOrder?: boolean;
  attempt: (key: SpeechKey) => Promise<{ value: T; requestId: string | null }>;
}

function shuffle<T>(xs: T[], random: () => number): T[] {
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

/** Tries each usable key once, cooling keys that fail for key-level reasons. */
export async function runPooled<T>(deps: PoolDeps, call: PoolCall<T>): Promise<{ value: T; key: SpeechKey }> {
  if (call.keys.length === 0) throw new VoiceError("not_configured", "no speech keys configured for this feature");
  const order = call.preserveOrder ? call.keys : shuffle(call.keys, deps.random ?? Math.random);
  let soonest = Number.POSITIVE_INFINITY;
  let last: VoiceError | null = null;
  for (const key of order) {
    const until = await deps.state.coolUntil(key.provider, key.fp, call.scope);
    if (until) {
      soonest = Math.min(soonest, until);
      continue;
    }
    if (!(await deps.state.acquire(key.provider, key.fp, call.maxInflight))) continue;
    try {
      const { value, requestId } = await call.attempt(key);
      await deps.usage.record({
        provider: key.provider,
        keyFp: key.fp,
        feature: call.feature,
        units: call.units,
        unitKind: call.unitKind,
        status: "OK",
        requestId,
      });
      return { value, key };
    } catch (e) {
      if (!(e instanceof VoiceError)) throw e;
      await deps.usage.record({
        provider: key.provider,
        keyFp: key.fp,
        feature: call.feature,
        units: 0,
        unitKind: call.unitKind,
        status: statusOf(e),
        requestId: e.requestId,
      });
      if (INPUT_ERRORS.has(e.code)) throw e;
      await coolFor(deps, key, call.scope, e);
      last = e;
    } finally {
      await deps.state.release(key.provider, key.fp);
    }
  }
  const now = (deps.now ?? Date.now)();
  const retryAfterS = Number.isFinite(soonest) ? Math.max(1, Math.ceil((soonest - now) / 1000)) : COOL_SECONDS.rate;
  throw new VoiceError("exhausted", `every ${call.scope} key is resting${last ? ` (last: ${last.code})` : ""}`, {
    retryable: true,
    retryAfterS,
  });
}

/** A cloned voice lives on one vendor account, so its calls cannot fail over to another key. */
export async function runPinned<T>(
  deps: PoolDeps,
  key: SpeechKey,
  call: Omit<PoolCall<T>, "keys" | "attempt"> & { attempt: () => Promise<{ value: T; requestId: string | null }> },
): Promise<T> {
  const until = await deps.state.coolUntil(key.provider, key.fp, call.scope);
  if (until) {
    const now = (deps.now ?? Date.now)();
    throw new VoiceError("exhausted", "the voice account is resting", {
      retryable: true,
      retryAfterS: Math.max(1, Math.ceil((until - now) / 1000)),
    });
  }
  const { value } = await runPooled(deps, { ...call, keys: [key], attempt: () => call.attempt() });
  return value;
}
