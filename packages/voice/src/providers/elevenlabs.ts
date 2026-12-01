import { z } from "zod";
import { VoiceError } from "../errors.js";
import { readJson, speechCall, type FetchLike } from "../http.js";
import type { SpeechKey } from "../keys.js";
import type { AudioInput, SynthesisOutput, Transcript } from "../types.js";

const STT_TIMEOUT_MS = 45_000;
const TTS_TIMEOUT_MS = 30_000;
const CLONE_TIMEOUT_MS = 60_000;
const SMALL_TIMEOUT_MS = 10_000;

const ScribeWord = z.object({
  text: z.string(),
  start: z.number().nullable().optional(),
  end: z.number().nullable().optional(),
  type: z.string().optional(),
  speaker_id: z.string().nullable().optional(),
});
const ScribeResponse = z.object({
  language_code: z.string().nullable().optional(),
  language_probability: z.number().nullable().optional(),
  text: z.string(),
  words: z.array(ScribeWord).optional(),
});

const ISO3: Record<string, string> = { eng: "en", vie: "vi" };

export interface ScribeOptions {
  language?: "en" | "vi";
  diarize?: boolean;
  keyterms?: readonly string[];
  tagAudioEvents?: boolean;
}

export async function scribeTranscribe(
  key: SpeechKey,
  audio: AudioInput,
  opts: ScribeOptions,
  fetchImpl?: FetchLike,
): Promise<{ value: Transcript; requestId: string | null }> {
  const fd = new FormData();
  fd.append("model_id", "scribe_v2");
  fd.append("file", new Blob([audio.bytes as BlobPart], { type: audio.mime }), audio.filename);
  if (opts.language) fd.append("language_code", opts.language);
  fd.append("timestamps_granularity", "word");
  fd.append("tag_audio_events", opts.tagAudioEvents ? "true" : "false");
  if (opts.diarize) fd.append("diarize", "true");
  for (const term of (opts.keyterms ?? []).slice(0, 100)) {
    if (term.length <= 50 && term.trim().split(/\s+/).length <= 5) fd.append("keyterms", term);
  }
  const { response, requestId } = await speechCall({
    key,
    path: "/v1/speech-to-text",
    method: "POST",
    body: fd,
    timeoutMs: STT_TIMEOUT_MS,
    fetchImpl,
  });
  const parsed = ScribeResponse.safeParse(await readJson(response));
  if (!parsed.success) throw new VoiceError("schema", "scribe response failed validation");
  const r = parsed.data;
  const code = r.language_code ?? null;
  return {
    requestId,
    value: {
      text: r.text.trim(),
      language: code ? (ISO3[code] ?? code) : null,
      languageProbability: r.language_probability ?? null,
      words: (r.words ?? [])
        .filter((w) => (w.type ?? "word") === "word")
        .map((w) => ({
          text: w.text,
          startMs: Math.round((w.start ?? 0) * 1000),
          endMs: Math.round((w.end ?? 0) * 1000),
          speaker: w.speaker_id ?? null,
        })),
      provider: "elevenlabs",
      keyFp: key.fp,
    },
  };
}

const TokenResponse = z.object({ token: z.string().min(16) });

/** Single-use token so the browser can open realtime Scribe without the account key. */
export async function scribeRealtimeToken(
  key: SpeechKey,
  maxSessionSeconds: number,
  fetchImpl?: FetchLike,
): Promise<{ value: string; requestId: string | null }> {
  const secs = Math.max(30, Math.min(900, Math.round(maxSessionSeconds)));
  const { response, requestId } = await speechCall({
    key,
    path: `/v1/single-use-token/realtime_scribe?max_session_duration_seconds=${secs}`,
    method: "POST",
    timeoutMs: SMALL_TIMEOUT_MS,
    fetchImpl,
  });
  const parsed = TokenResponse.safeParse(await readJson(response));
  if (!parsed.success) throw new VoiceError("schema", "token response failed validation");
  return { value: parsed.data.token, requestId };
}

export interface ElevenTtsOptions {
  modelId: string;
  language?: "en" | "vi";
  stability?: number;
  similarityBoost?: number;
  style?: number;
  speed?: number;
  pronunciationDictionaries?: readonly { id: string; versionId: string }[];
  previousText?: string;
}

export async function elevenTts(
  key: SpeechKey,
  voiceId: string,
  text: string,
  opts: ElevenTtsOptions,
  fetchImpl?: FetchLike,
): Promise<{ value: SynthesisOutput; requestId: string | null }> {
  const body: Record<string, unknown> = {
    text,
    model_id: opts.modelId,
    apply_text_normalization: "auto",
    voice_settings: {
      stability: opts.stability ?? 0.5,
      similarity_boost: opts.similarityBoost ?? 0.85,
      style: opts.style ?? 0,
      use_speaker_boost: true,
      ...(opts.speed ? { speed: opts.speed } : {}),
    },
  };
  if (opts.language) body.language_code = opts.language;
  if (opts.previousText) body.previous_text = opts.previousText;
  if (opts.pronunciationDictionaries?.length) {
    body.pronunciation_dictionary_locators = opts.pronunciationDictionaries
      .slice(0, 3)
      .map((d) => ({ pronunciation_dictionary_id: d.id, version_id: d.versionId }));
  }
  const { response, requestId } = await speechCall({
    key,
    path: `/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`,
    method: "POST",
    headers: { "content-type": "application/json", accept: "audio/mpeg" },
    body: JSON.stringify(body),
    timeoutMs: TTS_TIMEOUT_MS,
    fetchImpl,
  });
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length < 64) throw new VoiceError("schema", "synthesis returned no audio");
  return { value: { bytes, mime: "audio/mpeg" }, requestId };
}

const AddVoiceResponse = z.object({ voice_id: z.string().min(1) });

export async function elevenCreateVoice(
  key: SpeechKey,
  name: string,
  samples: readonly AudioInput[],
  opts: { removeBackgroundNoise?: boolean; language?: "en" | "vi" | "multi" },
  fetchImpl?: FetchLike,
): Promise<{ value: string; requestId: string | null }> {
  const fd = new FormData();
  fd.append("name", name);
  fd.append("remove_background_noise", opts.removeBackgroundNoise ? "true" : "false");
  if (opts.language && opts.language !== "multi") fd.append("labels", JSON.stringify({ language: opts.language }));
  for (const s of samples) fd.append("files", new Blob([s.bytes as BlobPart], { type: s.mime }), s.filename);
  const { response, requestId } = await speechCall({
    key,
    path: "/v1/voices/add",
    method: "POST",
    body: fd,
    timeoutMs: CLONE_TIMEOUT_MS,
    fetchImpl,
  });
  const parsed = AddVoiceResponse.safeParse(await readJson(response));
  if (!parsed.success) throw new VoiceError("schema", "voice create response failed validation");
  return { value: parsed.data.voice_id, requestId };
}

export async function elevenDeleteVoice(
  key: SpeechKey,
  voiceId: string,
  fetchImpl?: FetchLike,
): Promise<{ value: true; requestId: string | null }> {
  const { requestId } = await speechCall({
    key,
    path: `/v1/voices/${encodeURIComponent(voiceId)}`,
    method: "DELETE",
    timeoutMs: SMALL_TIMEOUT_MS,
    fetchImpl,
  });
  return { value: true, requestId };
}

const SubscriptionResponse = z.object({
  tier: z.string(),
  character_count: z.number(),
  character_limit: z.number(),
  can_use_instant_voice_cloning: z.boolean(),
  voice_slots_used: z.number().optional(),
  voice_limit: z.number().optional(),
});

export interface ElevenCapability {
  tier: string;
  charactersLeft: number;
  canClone: boolean;
  voiceSlotsLeft: number | null;
}

export async function elevenSubscription(
  key: SpeechKey,
  fetchImpl?: FetchLike,
): Promise<{ value: ElevenCapability; requestId: string | null }> {
  const { response, requestId } = await speechCall({
    key,
    path: "/v1/user/subscription",
    timeoutMs: SMALL_TIMEOUT_MS,
    fetchImpl,
  });
  const parsed = SubscriptionResponse.safeParse(await readJson(response));
  if (!parsed.success) throw new VoiceError("schema", "subscription response failed validation");
  const s = parsed.data;
  return {
    requestId,
    value: {
      tier: s.tier,
      charactersLeft: Math.max(0, s.character_limit - s.character_count),
      canClone: s.can_use_instant_voice_cloning,
      voiceSlotsLeft:
        s.voice_limit !== undefined && s.voice_slots_used !== undefined ? Math.max(0, s.voice_limit - s.voice_slots_used) : null,
    },
  };
}
