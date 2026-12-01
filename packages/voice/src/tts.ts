import { keysFor, voiceSettings, type VoiceDeps } from "./config.js";
import { VoiceError } from "./errors.js";
import { runPinned } from "./pool.js";
import { elevenTts } from "./providers/elevenlabs.js";
import { fishTts } from "./providers/fish.js";
import type { SynthesisOutput, VoiceRef } from "./types.js";

export const MAX_SYNTHESIS_CHARS = 1500;

export interface SpeakOptions {
  language?: "en" | "vi";
  /** Prosody from the speaker's idiolect profile; 1 is the vendor default. */
  speed?: number;
  previousText?: string;
  pronunciationDictionaries?: readonly { id: string; versionId: string }[];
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
      const speed = opts.speed === undefined ? undefined : Math.max(0.7, Math.min(1.3, opts.speed));
      return runPinned(deps, key, {
        scope: "tts",
        feature: "tts",
        units: [...clean].length,
        unitKind: "characters",
        maxInflight: ref.provider === "fish_audio" ? settings.fishMaxInflight : settings.sttMaxInflight,
        attempt: () =>
          ref.provider === "fish_audio"
            ? fishTts(key, ref.voiceId, clean, { model: settings.fishTtsModel, ...(speed ? { speed } : {}) }, deps.fetchImpl)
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
