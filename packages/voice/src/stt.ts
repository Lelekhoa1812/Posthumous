import { keysFor, voiceSettings, type VoiceDeps } from "./config.js";
import { VoiceError } from "./errors.js";
import { scriptMatches } from "./metrics/index.js";
import { runPooled } from "./pool.js";
import { fishAsr } from "./providers/fish.js";
import { scribeRealtimeToken, scribeTranscribe, type ScribeOptions } from "./providers/elevenlabs.js";
import type { AudioInput, Transcript } from "./types.js";

export interface TranscribeOptions extends ScribeOptions {
  /** Realtime sessions bill differently; batch is the default. */
  feature?: "stt_batch";
}

export interface Transcriber {
  transcribe(audio: AudioInput, opts?: TranscribeOptions): Promise<Transcript>;
  realtimeToken(maxSessionSeconds: number): Promise<{ token: string; keyFp: string }>;
}

/**
 * Scribe across the ElevenLabs pool first. Fish ASR is an English-only backup because it returned
 * the wrong script for Vietnamese audio, so its output must pass a Latin-script check.
 */
export function createTranscriber(deps: VoiceDeps): Transcriber {
  const settings = voiceSettings(deps.env ?? process.env);
  const seconds = (a: AudioInput) => Math.max(0, Math.round(a.durationMs / 100) / 10);

  return {
    async transcribe(audio, opts = {}) {
      if (audio.durationMs < 100) throw new VoiceError("invalid_audio", "audio is shorter than 100 ms");
      try {
        const { value } = await runPooled(deps, {
          keys: keysFor("elevenlabs", "stt", deps),
          scope: "stt",
          feature: "stt_batch",
          units: seconds(audio),
          unitKind: "audio_seconds",
          maxInflight: settings.sttMaxInflight,
          attempt: (key) => scribeTranscribe(key, audio, opts, deps.fetchImpl),
        });
        return value;
      } catch (e) {
        const fallbackAllowed =
          opts.language === "en" && e instanceof VoiceError && (e.code === "exhausted" || e.code === "not_configured");
        if (!fallbackAllowed) throw e;
      }
      const { value } = await runPooled(deps, {
        keys: keysFor("fish_audio", "asr", deps),
        scope: "asr",
        feature: "stt_batch",
        units: seconds(audio),
        unitKind: "audio_seconds",
        maxInflight: settings.fishMaxInflight,
        attempt: (key) => fishAsr(key, audio, "en", deps.fetchImpl),
      });
      if (value.text && !scriptMatches(value.text, "en")) {
        throw new VoiceError("wrong_language", "backup transcription came back in the wrong script");
      }
      return { ...value, language: "en" };
    },

    async realtimeToken(maxSessionSeconds) {
      const { value, key } = await runPooled(deps, {
        keys: keysFor("elevenlabs", "stt", deps),
        scope: "stt",
        feature: "stt_realtime",
        units: 1,
        unitKind: "requests",
        maxInflight: settings.sttMaxInflight,
        attempt: (k) => scribeRealtimeToken(k, maxSessionSeconds, deps.fetchImpl),
      });
      return { token: value, keyFp: key.fp };
    },
  };
}
