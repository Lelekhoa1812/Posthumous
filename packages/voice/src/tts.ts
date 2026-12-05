import { keysFor, voiceSettings, type VoiceDeps } from "./config";
import { VoiceError } from "./errors";
import { isMemorialSlot } from "./keys";
import { runPinned } from "./pool";
import { elevenTts } from "./providers/elevenlabs";
import { assertMemorialFishModel, fishTts, memorialFishPlayback } from "./providers/fish";
import { minimaxBaseUrl, minimaxTts } from "./providers/minimax";
import type { SynthesisOutput, VoiceRef } from "./types";

export const MAX_SYNTHESIS_CHARS = 1500;

export interface SpeakOptions {
  language?: "en" | "vi";
  /** Prosody from the speaker's idiolect profile; 1 is the vendor default. */
  speed?: number;
  previousText?: string;
  pronunciationDictionaries?: readonly { id: string; versionId: string }[];
  /**
   * `memorial` speaks to the family: a memorial Fish model (free `s3-pro-free` unless paid use is on), memorial key pool, the lowest latency that model accepts, streamed body.
   * Omit this for the bench. The bench may still select `s2.1-pro-free`.
   */
  audience?: "memorial" | "bench";
  /** Fish output container. Probes stay on the default mp3. Playback asks for wav. */
  format?: "mp3" | "wav" | "opus" | "pcm";
  /** Fish context-aware text normalisation for numbers, dates and abbreviations (not audio loudness). */
  normalize?: boolean;
  /** Fish vendor audio loudness normalisation (`prosody.normalize_loudness`). */
  normalizeLoudness?: boolean;
  /** Fish model for this call. Omit it to use the configured default (`FISH_AUDIO_TTS_MODEL`, else `s2.1-pro`). */
  model?: string;
}

export interface Synthesiser {
  speak(ref: VoiceRef, text: string, opts?: SpeakOptions): Promise<SynthesisOutput>;
}

/**
 * Speaks with a cloned voice. Callers decide what text is allowed (verified answers and fixed previews);
 * this layer only bounds length and routes to the account that owns the voice.
 */
export function createSynthesiser(deps: VoiceDeps): Synthesiser {
  const settings = voiceSettings(deps.env ?? process.env);
  return {
    async speak(ref, text, opts = {}) {
      const clean = text.normalize("NFC").trim();
      if (!clean) throw new VoiceError("invalid_request", "nothing to speak");
      if ([...clean].length > MAX_SYNTHESIS_CHARS) throw new VoiceError("invalid_request", "text is too long to speak");
      const key = keysFor(ref.provider, "any", deps).find((k) => k.fp === ref.keyFp);
      if (!key) throw new VoiceError("not_configured", "the account that holds this voice is not configured");
      const memorial = opts.audience === "memorial";
      const speed = opts.speed === undefined ? undefined : Math.max(0.7, Math.min(1.3, opts.speed));
      if (memorial && ref.provider === "fish_audio") {
        const env = deps.env ?? process.env;
        assertMemorialFishModel(opts.model ?? settings.fishTtsModel, env);
        if (!isMemorialSlot(key.slot, env.FISH_AUDIO_MEMORIAL_KEY_INDEXES)) {
          throw new VoiceError("not_configured", "this fish key is bench-only");
        }
      }
      if (memorial && ref.provider === "minimax") {
        // ADR 0011: Fish is the only service that speaks to families. A MiniMax replica is bench-only until that ADR is amended.
        throw new VoiceError("not_configured", "minimax voices are bench-only and do not speak to families");
      }
      if (ref.provider === "minimax" && opts.format && opts.format !== "mp3" && opts.format !== "wav") {
        throw new VoiceError("invalid_request", "minimax returns mp3 or wav only");
      }
      const playback = memorial && ref.provider === "fish_audio" ? memorialFishPlayback(speed ?? 1, opts.model ?? settings.fishTtsModel) : null;
      const minimaxBase = ref.provider === "minimax" ? minimaxBaseUrl(deps.env ?? process.env) : undefined;
      return runPinned(deps, key, {
        scope: "tts",
        feature: "tts",
        units: [...clean].length,
        unitKind: "characters",
        maxInflight:
          ref.provider === "fish_audio" ? settings.fishMaxInflight : ref.provider === "minimax" ? settings.minimaxMaxInflight : settings.sttMaxInflight,
        attempt: () =>
          ref.provider === "minimax"
            ? minimaxTts(
                key,
                ref.voiceId,
                clean,
                {
                  baseUrl: minimaxBase,
                  format: opts.format === "wav" ? "wav" : "mp3",
                  ...(opts.language ? { language: opts.language } : {}),
                  ...(speed ? { speed } : {}),
                },
                deps.fetchImpl,
              )
            : ref.provider === "fish_audio"
            ? fishTts(
                key,
                ref.voiceId,
                clean,
                {
                  model: opts.model ?? settings.fishTtsModel,
                  ...(playback
                    ? { latency: playback.latency, chunkLength: playback.chunkLength ?? undefined }
                    : { latency: "normal" as const }),
                  ...(opts.format ? { format: opts.format } : {}),
                  ...(opts.normalize !== undefined ? { normalize: opts.normalize } : {}),
                  ...(opts.normalizeLoudness !== undefined ? { normalizeLoudness: opts.normalizeLoudness } : {}),
                  ...(speed ? { speed } : {}),
                },
                deps.fetchImpl,
              )
            : elevenTts(
                key,
                ref.voiceId,
                clean,
                {
                  modelId: settings.elevenTtsModel,
                  ...(opts.language ? { language: opts.language } : {}),
                  ...(speed ? { speed } : {}),
                  ...(opts.previousText ? { previousText: opts.previousText } : {}),
                  ...(opts.pronunciationDictionaries ? { pronunciationDictionaries: opts.pronunciationDictionaries } : {}),
                },
                deps.fetchImpl,
              ),
      });
    },
  };
}
