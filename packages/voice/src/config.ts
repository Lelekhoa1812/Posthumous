import type { FetchLike } from "./http";
import { loadSpeechKeys, slotFilter, type SpeechKey, type SpeechProvider } from "./keys";
import { FISH_DEFAULT_MEMORIAL_MODEL } from "./providers/fish";
import type { FishWebSocketCtor } from "./providers/fish-ws";
import type { PoolDeps } from "./pool";

export interface VoiceDeps extends PoolDeps {
  env?: Record<string, string | undefined>;
  fetchImpl?: FetchLike;
  /** Injectable WebSocket constructor for unit tests only. Rejected in production (Invariant 8). */
  webSocketImpl?: FishWebSocketCtor;
  /** Absent until a speaker model is wired. Similarity then stays not measured. */
  speaker?: import("./speaker").SpeakerVerifier;
}

export interface VoiceSettings {
  fishTtsModel: string;
  elevenTtsModel: string;
  sttMaxInflight: number;
  fishMaxInflight: number;
  minimaxMaxInflight: number;
}

export function voiceSettings(env: Record<string, string | undefined> = process.env): VoiceSettings {
  return {
    fishTtsModel: env.FISH_AUDIO_TTS_MODEL?.trim() || FISH_DEFAULT_MEMORIAL_MODEL,
    elevenTtsModel: env.ELEVENLABS_TTS_MODEL?.trim() || "eleven_v3",
    sttMaxInflight: 2,
    fishMaxInflight: 5,
    minimaxMaxInflight: 2,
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
