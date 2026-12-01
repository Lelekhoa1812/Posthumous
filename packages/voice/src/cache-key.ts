import { createHash } from "node:crypto";
import { normalizeSpeechText } from "./sentences";

export interface SpeechCacheSettings {
  latency: "low" | "normal" | "balanced";
  format: "mp3" | "wav" | "opus" | "pcm";
  normalize: boolean;
  speed: number;
  /** Null means the vendor default for the format. */
  sampleRate: number | null;
  /** Null means the vendor default. Fish documents 100–300. */
  chunkLength: number | null;
}

/**
 * sha256 of model, replica, normalised text and the settings that change the audio.
 * The digest is safe to store. It does not contain the spoken text.
 */
export function speechCacheDigest(input: {
  model: string;
  replicaId: string;
  text: string;
  settings: SpeechCacheSettings;
}): string {
  const body = JSON.stringify({
    model: input.model,
    replicaId: input.replicaId,
    text: normalizeSpeechText(input.text),
    settings: {
      latency: input.settings.latency,
      format: input.settings.format,
      normalize: input.settings.normalize,
      speed: input.settings.speed,
      sampleRate: input.settings.sampleRate,
      chunkLength: input.settings.chunkLength,
    },
  });
  return createHash("sha256").update(body).digest("hex");
}
