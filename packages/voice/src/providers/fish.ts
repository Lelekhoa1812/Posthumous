import { z } from "zod";
import type { SpeechCacheSettings } from "../cache-key";
import { VoiceError } from "../errors";
import { readJson, speechCall, type FetchLike } from "../http";
import type { SpeechKey } from "../keys";
import type { AudioInput, SynthesisOutput, Transcript } from "../types";

/** Paid model ($15 per million UTF-8 bytes, Fish pricing docs checked 2026-12-03). Omitting the header also bills it. */
export const FISH_PAID_MODEL = "s2.1-pro";
/** Bench only. Its free window ended (Fish blog: through 30 Nov 2026). Memorial playback refuses this id. */
export const FISH_FREE_MODEL = "s2.1-pro-free";
/**
 * The $0 model under fair-use limits (Fish pricing docs, checked 2026-12-03). The memorial default while the project
 * runs on the free tier (user decision 2026-12-03). `latency: "low"` is not available on it.
 */
export const FISH_FREE_MEMORIAL_MODEL = "s3-pro-free";
/** Paid models memorial playback may use when `FISH_AUDIO_ALLOW_PAID=1`. */
export const FISH_PAID_MEMORIAL_MODELS = [FISH_PAID_MODEL, "s3-pro"] as const;
/**
 * Models memorial playback may use. The free model is the default; the paid ones are admitted only when paid use is
 * allowed, and then per voice by the activation probe (ADR 0011 amendments 2026-12-02 and 2026-12-03, fish-model.ts).
 */
export const FISH_MEMORIAL_MODELS = [FISH_FREE_MEMORIAL_MODEL, ...FISH_PAID_MEMORIAL_MODELS] as const;
export type FishMemorialModel = (typeof FISH_MEMORIAL_MODELS)[number];
export const FISH_DEFAULT_MEMORIAL_MODEL: FishMemorialModel = FISH_FREE_MEMORIAL_MODEL;

export function isFishMemorialModel(model: string): model is FishMemorialModel {
  return (FISH_MEMORIAL_MODELS as readonly string[]).includes(model);
}

/** Paid Fish models are refused unless the operator opts in. The project runs on the free tier. */
export function fishPaidAllowed(env: Record<string, string | undefined> = process.env): boolean {
  return env.FISH_AUDIO_ALLOW_PAID?.trim() === "1";
}

/** The memorial models this deployment may speak with, default first. */
export function memorialFishModels(env: Record<string, string | undefined> = process.env): readonly FishMemorialModel[] {
  return fishPaidAllowed(env) ? FISH_MEMORIAL_MODELS : [FISH_FREE_MEMORIAL_MODEL];
}

/**
 * Lowest latency each model accepts (`low` | `balanced` | `normal`). `low` is not available on the free model.
 * https://docs.fish.audio/developer-guide/models-pricing/pricing-and-rate-limits
 */
export function fishLatencyFor(model: string): "low" | "balanced" {
  return model.trim() === FISH_FREE_MEMORIAL_MODEL ? "balanced" : "low";
}
/** Lowest latency on the paid models. */
export const MEMORIAL_FISH_LATENCY = "low" as const;
/** Documented minimum. Smaller chunks start audio sooner. Range is 100–300. */
export const MEMORIAL_FISH_CHUNK_LENGTH = 100;

export function assertMemorialFishModel(model: string, env: Record<string, string | undefined> = process.env): void {
  const id = model.trim();
  if (!isFishMemorialModel(id)) {
    throw new VoiceError("invalid_request", "memorial playback requires a memorial fish model");
  }
  if (id !== FISH_FREE_MEMORIAL_MODEL && !fishPaidAllowed(env)) {
    throw new VoiceError("invalid_request", "paid fish models are off; set FISH_AUDIO_ALLOW_PAID=1 to use them");
  }
}

/** Settings memorial Fish playback sends, and the same values that enter the cache digest. */
export function memorialFishPlayback(speed = 1, model: string = FISH_DEFAULT_MEMORIAL_MODEL): SpeechCacheSettings {
  return {
    latency: fishLatencyFor(model),
    format: "mp3",
    normalize: true,
    speed,
    sampleRate: null,
    chunkLength: MEMORIAL_FISH_CHUNK_LENGTH,
  };
}

const TTS_TIMEOUT_MS = 30_000;
const CREATE_TIMEOUT_MS = 90_000;
const ASR_TIMEOUT_MS = 45_000;
const SMALL_TIMEOUT_MS = 10_000;
const TRAIN_POLL_MS = 1_500;
const TRAIN_WAIT_MS = 45_000;

const FishModel = z.object({
  _id: z.string().min(1),
  state: z.string(),
  visibility: z.string().optional(),
  languages: z.array(z.string()).optional(),
});

export interface FishVoice {
  voiceId: string;
  state: string;
  languages: string[];
}

export interface FishSample extends AudioInput {
  /** Exact words spoken in the sample; improves alignment when present. */
  transcript?: string;
}

async function fishGetModel(key: SpeechKey, id: string, fetchImpl?: FetchLike): Promise<FishVoice> {
  const { response } = await speechCall({
    key,
    path: `/model/${encodeURIComponent(id)}`,
    timeoutMs: SMALL_TIMEOUT_MS,
    fetchImpl,
  });
  const parsed = FishModel.safeParse(await readJson(response));
  if (!parsed.success) throw new VoiceError("schema", "fish model response failed validation");
  return { voiceId: parsed.data._id, state: parsed.data.state, languages: parsed.data.languages ?? [] };
}

export async function fishCreateVoice(
  key: SpeechKey,
  title: string,
  samples: readonly FishSample[],
  opts: { enhance?: boolean; sleep?: (ms: number) => Promise<void> } = {},
  fetchImpl?: FetchLike,
): Promise<{ value: FishVoice; requestId: string | null }> {
  if (samples.length === 0) throw new VoiceError("invalid_audio", "at least one sample is required");
  const allTranscribed = samples.every((s) => s.transcript && s.transcript.trim().length > 0);
  const fd = new FormData();
  fd.append("type", "tts");
  fd.append("title", title);
  fd.append("visibility", "private");
  fd.append("train_mode", "fast");
  fd.append("enhance_audio_quality", opts.enhance ? "true" : "false");
  for (const s of samples) {
    fd.append("voices", new Blob([s.bytes as BlobPart], { type: s.mime }), s.filename);
    if (allTranscribed) fd.append("texts", (s.transcript ?? "").trim());
  }
  const { response, requestId } = await speechCall({
    key,
    path: "/model",
    method: "POST",
    body: fd,
    timeoutMs: CREATE_TIMEOUT_MS,
    fetchImpl,
  });
  const parsed = FishModel.safeParse(await readJson(response));
  if (!parsed.success) throw new VoiceError("schema", "fish create response failed validation");
  if (parsed.data.visibility && parsed.data.visibility !== "private") {
    await fishDeleteVoice(key, parsed.data._id, fetchImpl).catch(() => undefined);
    throw new VoiceError("provider_error", "fish created a voice that is not private");
  }
  let voice: FishVoice = { voiceId: parsed.data._id, state: parsed.data.state, languages: parsed.data.languages ?? [] };
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const deadline = Date.now() + TRAIN_WAIT_MS;
  while (voice.state !== "trained" && voice.state !== "failed" && Date.now() < deadline) {
    await sleep(TRAIN_POLL_MS);
    voice = await fishGetModel(key, voice.voiceId, fetchImpl);
  }
  if (voice.state !== "trained") {
    await fishDeleteVoice(key, voice.voiceId, fetchImpl).catch(() => undefined);
    throw new VoiceError(voice.state === "failed" ? "invalid_audio" : "timeout", `fish voice training ended in ${voice.state}`, {
      retryable: voice.state !== "failed",
    });
  }
  return { value: voice, requestId };
}

/** Idempotent: a voice that is already gone counts as deleted. */
export async function fishDeleteVoice(
  key: SpeechKey,
  voiceId: string,
  fetchImpl?: FetchLike,
): Promise<{ value: true; requestId: string | null }> {
  try {
    const { requestId } = await speechCall({
      key,
      path: `/model/${encodeURIComponent(voiceId)}`,
      method: "DELETE",
      timeoutMs: SMALL_TIMEOUT_MS,
      fetchImpl,
    });
    return { value: true, requestId };
  } catch (e) {
    if (e instanceof VoiceError && e.code === "not_found") return { value: true, requestId: e.requestId };
    throw e;
  }
}

export interface FishTtsOptions {
  model?: string;
  format?: "mp3" | "wav" | "opus" | "pcm";
  /** `low` is lowest latency, `balanced` is reduced, `normal` is the stable mode. */
  latency?: "low" | "normal" | "balanced";
  /** Fish `chunk_length`, 100–300. */
  chunkLength?: number;
  speed?: number;
  volume?: number;
  temperature?: number;
  topP?: number;
  /** Vendor loudness. Memorial playback turns this off and sets level itself. */
  normalize?: boolean;
}

const MIME: Record<NonNullable<FishTtsOptions["format"]>, SynthesisOutput["mime"]> = {
  mp3: "audio/mpeg",
  wav: "audio/wav",
  opus: "audio/ogg",
  pcm: "audio/pcm",
};

/**
 * A RIFF/WAVE body must hold every byte its headers declare. A cut stream has a data chunk longer than the bytes it got.
 * Bodies that are not RIFF (MP3, Opus) are not checked here; the transport checks below cover them.
 */
export function wavBodyComplete(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 12) return false;
  const ascii = (start: number, len: number) => String.fromCharCode(...bytes.subarray(start, start + len));
  if (ascii(0, 4) !== "RIFF" || ascii(8, 4) !== "WAVE") return true;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(4, true) + 8 > bytes.byteLength) return false;
  let offset = 12;
  while (offset + 8 <= bytes.byteLength) {
    const id = ascii(offset, 4);
    const size = view.getUint32(offset + 4, true);
    if (id === "data") return offset + 8 + size <= bytes.byteLength;
    offset += 8 + size + (size % 2);
  }
  return false;
}

/** A size Fish writes into a streamed WAV header before it knows the length (0xFFFFFFxx). */
function placeholderSize(size: number): boolean {
  return size >= 0xffff_0000;
}

/**
 * Fish streams WAV with placeholder RIFF and data sizes, because the length is unknown when the header is sent.
 * Once the stream has ended normally (not cut by our deadline), the real sizes are known: write them in, trimmed to
 * whole sample frames, so the file parses and its length is checkable. Any other WAV is returned unchanged.
 */
export function finaliseStreamedWav(bytes: Uint8Array): Uint8Array {
  if (bytes.byteLength < 44) return bytes;
  const ascii = (start: number, len: number) => String.fromCharCode(...bytes.subarray(start, start + len));
  if (ascii(0, 4) !== "RIFF" || ascii(8, 4) !== "WAVE") return bytes;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (!placeholderSize(view.getUint32(4, true))) return bytes;
  let offset = 12;
  let blockAlign = 1;
  while (offset + 8 <= bytes.byteLength) {
    const id = ascii(offset, 4);
    const size = view.getUint32(offset + 4, true);
    if (id === "fmt " && offset + 8 + 16 <= bytes.byteLength) blockAlign = Math.max(1, view.getUint16(offset + 8 + 12, true));
    if (id === "data") {
      if (!placeholderSize(size)) return bytes;
      const available = bytes.byteLength - (offset + 8);
      const dataSize = available - (available % blockAlign);
      const out = bytes.slice(0, offset + 8 + dataSize);
      const outView = new DataView(out.buffer, out.byteOffset, out.byteLength);
      outView.setUint32(4, out.byteLength - 8, true);
      outView.setUint32(offset + 4, dataSize, true);
      return out;
    }
    if (placeholderSize(size)) return bytes;
    offset += 8 + size + (size % 2);
  }
  return bytes;
}

/**
 * Reads the streamed body up to the deadline. When the deadline cancels the stream, the reader sees a normal end,
 * so the deadline flag decides the outcome. A cut body is `tts_truncated`, never a success, and is never cached.
 */
async function readStreamedAudio(response: Response, startedAt: number, timeoutMs: number): Promise<{ bytes: Uint8Array; ttfbMs: number }> {
  const body = response.body;
  if (!body) throw new VoiceError("schema", "fish synthesis returned no audio");
  // A locked stream cannot be cancelled through the stream itself. Cancel through the reader, which ends a pending read.
  const reader = body.getReader();
  let deadlineHit = false;
  const timer = setTimeout(() => {
    deadlineHit = true;
    void reader.cancel().catch(() => undefined);
  }, timeoutMs);
  const parts: Uint8Array[] = [];
  let total = 0;
  let ttfbMs: number | null = null;
  try {
    while (true) {
      const step = await reader.read();
      if (step.done) break;
      if (!step.value || step.value.byteLength === 0) continue;
      if (ttfbMs === null) ttfbMs = Date.now() - startedAt;
      parts.push(step.value);
      total += step.value.byteLength;
    }
  } catch (error) {
    if (ttfbMs === null) {
      throw new VoiceError("timeout", "fish synthesis timed out before the first audio byte", { retryable: true });
    }
    if (deadlineHit) throw new VoiceError("tts_truncated", "fish synthesis stopped before the end of the audio", { retryable: true });
    throw error;
  } finally {
    clearTimeout(timer);
  }
  if (ttfbMs === null || total < 64) {
    if (deadlineHit) throw new VoiceError("timeout", "fish synthesis timed out before the first audio byte", { retryable: true });
    throw new VoiceError("schema", "fish synthesis returned no audio");
  }
  const raw = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    raw.set(part, offset);
    offset += part.byteLength;
  }
  const declared = Number(response.headers.get("content-length"));
  const truncatedByDeadline = deadlineHit;
  const shortOfLength = Number.isFinite(declared) && declared > 0 && total < declared;
  // Sizes are filled in only for a stream that ended on its own; a deadline cut stays a truncation.
  const bytes = truncatedByDeadline ? raw : finaliseStreamedWav(raw);
  if (truncatedByDeadline || shortOfLength || !wavBodyComplete(bytes)) {
    throw new VoiceError("tts_truncated", "fish synthesis returned incomplete audio", { retryable: true });
  }
  return { bytes, ttfbMs };
}

export async function fishTts(
  key: SpeechKey,
  voiceId: string,
  text: string,
  opts: FishTtsOptions = {},
  fetchImpl?: FetchLike,
): Promise<{ value: SynthesisOutput; requestId: string | null }> {
  const format = opts.format ?? "mp3";
  const body: Record<string, unknown> = {
    text,
    reference_id: voiceId,
    format,
    latency: opts.latency ?? "normal",
    normalize: opts.normalize ?? true,
  };
  if (format === "mp3") body.mp3_bitrate = 128;
  if (opts.chunkLength !== undefined) body.chunk_length = opts.chunkLength;
  if (opts.speed !== undefined || opts.volume !== undefined) {
    body.prosody = { speed: opts.speed ?? 1, volume: opts.volume ?? 0 };
  }
  if (opts.temperature !== undefined) body.temperature = opts.temperature;
  if (opts.topP !== undefined) body.top_p = opts.topP;
  const started = Date.now();
  const { response, requestId } = await speechCall({
    key,
    path: "/v1/tts",
    method: "POST",
    headers: { "content-type": "application/json", model: opts.model ?? FISH_PAID_MODEL },
    body: JSON.stringify(body),
    timeoutMs: TTS_TIMEOUT_MS,
    fetchImpl,
  });
  const audio = await readStreamedAudio(response, started, Math.max(1_000, TTS_TIMEOUT_MS - (Date.now() - started)));
  return { value: { bytes: audio.bytes, mime: MIME[format], ttfbMs: audio.ttfbMs }, requestId };
}

const FishAsr = z.object({
  text: z.string(),
  duration: z.number().optional(),
  segments: z.array(z.object({ text: z.string(), start: z.number(), end: z.number() })).optional(),
});

export async function fishAsr(
  key: SpeechKey,
  audio: AudioInput,
  language: "en",
  fetchImpl?: FetchLike,
): Promise<{ value: Transcript; requestId: string | null }> {
  const fd = new FormData();
  fd.append("audio", new Blob([audio.bytes as BlobPart], { type: audio.mime }), audio.filename);
  fd.append("language", language);
  fd.append("ignore_timestamps", "false");
  const { response, requestId } = await speechCall({
    key,
    path: "/v1/asr",
    method: "POST",
    body: fd,
    timeoutMs: ASR_TIMEOUT_MS,
    fetchImpl,
  });
  const parsed = FishAsr.safeParse(await readJson(response));
  if (!parsed.success) throw new VoiceError("schema", "fish asr response failed validation");
  return {
    requestId,
    value: {
      text: parsed.data.text.trim(),
      language: null,
      languageProbability: null,
      words: (parsed.data.segments ?? []).map((s) => ({
        text: s.text,
        startMs: Math.round(s.start * 1000),
        endMs: Math.round(s.end * 1000),
        speaker: null,
      })),
      provider: "fish_audio",
      keyFp: key.fp,
    },
  };
}

const Credit = z.object({ credit: z.union([z.string(), z.number()]) });
const ModelList = z.object({ total: z.number() });

export async function fishCredit(key: SpeechKey, fetchImpl?: FetchLike): Promise<number> {
  const { response } = await speechCall({ key, path: "/wallet/self/api-credit", timeoutMs: SMALL_TIMEOUT_MS, fetchImpl });
  const parsed = Credit.safeParse(await readJson(response));
  if (!parsed.success) throw new VoiceError("schema", "fish credit response failed validation");
  const n = Number(parsed.data.credit);
  return Number.isFinite(n) ? n : 0;
}

const OwnModels = z.object({
  items: z.array(z.object({ _id: z.string().min(1), title: z.string().optional() })),
  has_more: z.boolean().optional(),
});

/** Private voices on this account whose title starts with `titlePrefix`. Reads at most `maxPages` pages of 50. */
export async function fishListOwnVoices(
  key: SpeechKey,
  titlePrefix: string,
  fetchImpl?: FetchLike,
  maxPages = 4,
): Promise<{ voiceId: string; title: string }[]> {
  const out: { voiceId: string; title: string }[] = [];
  for (let page = 1; page <= maxPages; page += 1) {
    const { response } = await speechCall({
      key,
      path: `/model?self=true&page_size=50&page_number=${page}&title=${encodeURIComponent(titlePrefix)}`,
      timeoutMs: SMALL_TIMEOUT_MS,
      fetchImpl,
    });
    const parsed = OwnModels.safeParse(await readJson(response));
    if (!parsed.success) throw new VoiceError("schema", "fish model list failed validation");
    for (const m of parsed.data.items) {
      const title = m.title ?? "";
      if (title.startsWith(titlePrefix)) out.push({ voiceId: m._id, title });
    }
    if (!parsed.data.has_more || parsed.data.items.length === 0) break;
  }
  return out;
}

export async function fishVoiceCount(key: SpeechKey, fetchImpl?: FetchLike): Promise<number> {
  const { response } = await speechCall({
    key,
    path: "/model?self=true&page_size=1",
    timeoutMs: SMALL_TIMEOUT_MS,
    fetchImpl,
  });
  const parsed = ModelList.safeParse(await readJson(response));
  if (!parsed.success) throw new VoiceError("schema", "fish model list failed validation");
  return parsed.data.total;
}
