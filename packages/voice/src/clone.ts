import { keysFor, voiceSettings, type VoiceDeps } from "./config";
import { VoiceError } from "./errors";
import { memorialSlots, type SpeechKey, type SpeechProvider } from "./keys";
import { runPinned, runPooled } from "./pool";
import { elevenCreateVoice, elevenDeleteVoice, elevenSubscription } from "./providers/elevenlabs";
import { fishCreateVoice, fishDeleteVoice, fishListOwnVoices, fishVoiceCount, type FishSample } from "./providers/fish";
import { assertBenchVoiceId, minimaxBaseUrl, minimaxCreateVoice, minimaxDeleteVoice } from "./providers/minimax";
import type { VoiceRef } from "./types";

const CAPABILITY_TTL_S = 6 * 3600;
const VOICE_COUNT_TTL_S = 600;

export interface CloneRequest {
  /** Opaque label sent to the vendor. Must not contain the person's name. */
  label: string;
  samples: readonly FishSample[];
  language: "en" | "vi" | "multi";
  prefer?: SpeechProvider;
  /** New memorial clones use Fish only, and only keys in `FISH_AUDIO_MEMORIAL_KEY_INDEXES`. */
  memorial?: boolean;
  /** `minimax` is bench only: labels must start `pr-test-` or `bench-`, and memorial clones are refused. */
}

export interface CloneResult {
  ref: VoiceRef;
  languages: string[];
}

export interface Cloner {
  /** ElevenLabs keys that can clone right now (paid plans only). */
  elevenCloneKeys(): Promise<SpeechKey[]>;
  clone(req: CloneRequest): Promise<CloneResult>;
  remove(ref: VoiceRef): Promise<void>;
  /**
   * Deletes Fish voices whose label starts with `labelPrefix` on every configured Fish account. Used when a
   * build stopped before its reference was saved. The prefix must name one replica (`pm-<12 hex>-`).
   */
  sweep(labelPrefix: string): Promise<number>;
}

const SWEEP_PREFIX = /^pm-[0-9a-f]{12}-$/;

/** Clone labels start with the random tail of the replica id. A UUIDv7 head is a timestamp, so it is not unique. */
export function replicaLabelPrefix(replicaId: string): string {
  const hex = replicaId.replace(/-/g, "").toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(hex)) throw new VoiceError("invalid_request", "replica id must be a uuid");
  return `pm-${hex.slice(-12)}-`;
}

export function createCloner(deps: VoiceDeps): Cloner {
  const settings = voiceSettings(deps.env ?? process.env);

  async function canClone(key: SpeechKey): Promise<boolean> {
    const cached = await deps.state.getFact(key.provider, key.fp, "can_clone");
    if (cached !== null) return cached === 1;
    try {
      const { value } = await elevenSubscription(key, deps.fetchImpl);
      const ok = value.canClone && (value.voiceSlotsLeft === null || value.voiceSlotsLeft > 0);
      await deps.state.setFact(key.provider, key.fp, "can_clone", ok ? 1 : 0, CAPABILITY_TTL_S);
      return ok;
    } catch (e) {
      if (e instanceof VoiceError && (e.code === "auth" || e.code === "quota")) {
        await deps.state.setFact(key.provider, key.fp, "can_clone", 0, CAPABILITY_TTL_S);
        return false;
      }
      throw e;
    }
  }

  async function fishOrder(keys: SpeechKey[]): Promise<SpeechKey[]> {
    const counted = await Promise.all(
      keys.map(async (k) => {
        let n = await deps.state.getFact(k.provider, k.fp, "voices");
        if (n === null) {
          n = await fishVoiceCount(k, deps.fetchImpl).catch(() => Number.MAX_SAFE_INTEGER);
          if (n !== Number.MAX_SAFE_INTEGER) await deps.state.setFact(k.provider, k.fp, "voices", n, VOICE_COUNT_TTL_S);
        }
        return { k, n };
      }),
    );
    return counted.sort((a, b) => a.n - b.n || a.k.slot - b.k.slot).map((c) => c.k);
  }

  return {
    async elevenCloneKeys() {
      const out: SpeechKey[] = [];
      for (const k of keysFor("elevenlabs", "clone", deps)) if (await canClone(k)) out.push(k);
      return out;
    },

    async clone(req) {
      if (!/^[a-z0-9-]{4,64}$/.test(req.label)) throw new VoiceError("invalid_request", "label must be an opaque slug");
      if (req.samples.length === 0) throw new VoiceError("invalid_audio", "at least one sample is required");
      const units = req.samples.reduce((s, x) => s + x.durationMs, 0) / 1000;
      if (req.prefer === "minimax") {
        if (req.memorial) throw new VoiceError("invalid_request", "new memorial clones use Fish only");
        assertBenchVoiceId(req.label);
        const baseUrl = minimaxBaseUrl(deps.env ?? process.env);
        const { value, key } = await runPooled(deps, {
          keys: keysFor("minimax", "clone", deps),
          scope: "clone",
          feature: "voice_clone",
          units: Math.round(units),
          unitKind: "audio_seconds",
          maxInflight: settings.minimaxMaxInflight,
          attempt: (k) => minimaxCreateVoice(k, req.label, req.samples, { baseUrl, language: req.language }, deps.fetchImpl),
        });
        return {
          ref: { provider: "minimax" as const, keyFp: key.fp, voiceId: value.voiceId },
          languages: req.language === "multi" ? [] : [req.language],
        };
      }
      if (req.memorial) {
        if (req.prefer === "elevenlabs") {
          throw new VoiceError("invalid_request", "new memorial clones use Fish only");
        }
        const env = deps.env ?? process.env;
        const slots = memorialSlots(env.FISH_AUDIO_MEMORIAL_KEY_INDEXES);
        const fishKeys = await fishOrder(keysFor("fish_audio", "clone", deps).filter((key) => slots.has(key.slot)));
        const { value, key } = await runPooled(deps, {
          keys: fishKeys,
          scope: "clone",
          feature: "voice_clone",
          units: Math.round(units),
          unitKind: "audio_seconds",
          maxInflight: settings.fishMaxInflight,
          preserveOrder: true,
          attempt: (k) => fishCreateVoice(k, req.label, req.samples, {}, deps.fetchImpl),
        });
        const n = await deps.state.getFact(key.provider, key.fp, "voices");
        if (n !== null) await deps.state.setFact(key.provider, key.fp, "voices", n + 1, VOICE_COUNT_TTL_S);
        return { ref: { provider: "fish_audio" as const, keyFp: key.fp, voiceId: value.voiceId }, languages: value.languages };
      }
      const eleven = req.prefer === "fish_audio" ? [] : await this.elevenCloneKeys();
      if (eleven.length > 0) {
        const { value, key } = await runPooled(deps, {
          keys: eleven,
          scope: "clone",
          feature: "voice_clone",
          units: Math.round(units),
          unitKind: "audio_seconds",
          maxInflight: settings.sttMaxInflight,
          attempt: (k) => elevenCreateVoice(k, req.label, req.samples, { language: req.language }, deps.fetchImpl),
        });
        return { ref: { provider: "elevenlabs", keyFp: key.fp, voiceId: value }, languages: req.language === "multi" ? [] : [req.language] };
      }
      const fishKeys = await fishOrder(keysFor("fish_audio", "clone", deps));
      const { value, key } = await runPooled(deps, {
        keys: fishKeys,
        scope: "clone",
        feature: "voice_clone",
        units: Math.round(units),
        unitKind: "audio_seconds",
        maxInflight: settings.fishMaxInflight,
        preserveOrder: true,
        attempt: (k) => fishCreateVoice(k, req.label, req.samples, {}, deps.fetchImpl),
      });
      const n = await deps.state.getFact(key.provider, key.fp, "voices");
      if (n !== null) await deps.state.setFact(key.provider, key.fp, "voices", n + 1, VOICE_COUNT_TTL_S);
      return { ref: { provider: "fish_audio", keyFp: key.fp, voiceId: value.voiceId }, languages: value.languages };
    },

    async remove(ref) {
      const key = keysFor(ref.provider, "any", deps).find((k) => k.fp === ref.keyFp);
      if (!key) throw new VoiceError("not_configured", "the account that holds this voice is not configured");
      const minimaxBase = ref.provider === "minimax" ? minimaxBaseUrl(deps.env ?? process.env) : undefined;
      await runPinned(deps, key, {
        scope: "clone",
        feature: "voice_delete",
        units: 1,
        unitKind: "requests",
        maxInflight:
          ref.provider === "fish_audio" ? settings.fishMaxInflight : ref.provider === "minimax" ? settings.minimaxMaxInflight : settings.sttMaxInflight,
        attempt: async () => {
          if (ref.provider === "fish_audio") return fishDeleteVoice(key, ref.voiceId, deps.fetchImpl);
          if (ref.provider === "minimax") return minimaxDeleteVoice(key, ref.voiceId, { baseUrl: minimaxBase }, deps.fetchImpl);
          try {
            return await elevenDeleteVoice(key, ref.voiceId, deps.fetchImpl);
          } catch (e) {
            if (e instanceof VoiceError && e.code === "not_found") return { value: true as const, requestId: e.requestId };
            throw e;
          }
        },
      });
      const n = await deps.state.getFact(key.provider, key.fp, "voices");
      if (n !== null && n > 0) await deps.state.setFact(key.provider, key.fp, "voices", n - 1, VOICE_COUNT_TTL_S);
    },

    async sweep(labelPrefix) {
      if (!SWEEP_PREFIX.test(labelPrefix)) throw new VoiceError("invalid_request", "sweep prefix must name one replica");
      let removed = 0;
      for (const key of keysFor("fish_audio", "any", deps)) {
        const found = await fishListOwnVoices(key, labelPrefix, deps.fetchImpl);
        for (const v of found) {
          await this.remove({ provider: "fish_audio", keyFp: key.fp, voiceId: v.voiceId });
          removed += 1;
        }
      }
      return removed;
    },
  };
}
