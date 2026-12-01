import type { FetchLike } from "./http.js";
import { loadSpeechKeys, slotFilter, type SpeechKey, type SpeechProvider } from "./keys.js";
import type { PoolDeps } from "./pool.js";

export interface VoiceDeps extends PoolDeps {
  env?: Record<string, string | undefined>;
  fetchImpl?: FetchLike;
}

export interface VoiceSettings {
  fishTtsModel: string;
  elevenTtsModel: string;
  sttMaxInflight: number;
  fishMaxInflight: number;
}

export function voiceSettings(env: Record<string, string | undefined> = process.env): VoiceSettings {
  return {
    fishTtsModel: env.FISH_AUDIO_TTS_MODEL?.trim() || "s2.1-pro-free",
    elevenTtsModel: env.ELEVENLABS_TTS_MODEL?.trim() || "eleven_v3",
    sttMaxInflight: 2,
    fishMaxInflight: 5,
  };
}

const ROLE_ENV: Record<string, string> = {
  "elevenlabs:stt": "ELEVENLABS_STT_SLOTS",
  "elevenlabs:clone": "ELEVENLABS_CLONE_SLOTS",
  "fish_audio:clone": "FISH_AUDIO_CLONE_SLOTS",
  "fish_audio:asr": "FISH_AUDIO_ASR_SLOTS",
};

/** Keys for one role; an unset `*_SLOTS` variable means every configured slot. */
export function keysFor(provider: SpeechProvider, role: "stt" | "clone" | "asr" | "any", deps: VoiceDeps): SpeechKey[] {
  const env = deps.env ?? process.env;
  const all = loadSpeechKeys(provider, env);
  if (role === "any") return all;
  const filter = slotFilter(env[ROLE_ENV[`${provider}:${role}`] ?? ""]);
  return filter ? all.filter(filter) : all;
}
