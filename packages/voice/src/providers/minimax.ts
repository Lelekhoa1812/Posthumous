import { z } from "zod";
import { encodeWav, parseWav } from "../audio/wav";
import { VoiceError, type VoiceErrorCode } from "../errors";
import { speechCall, type FetchLike } from "../http";
import type { SpeechKey } from "../keys";
import type { AudioInput, SynthesisOutput } from "../types";
import { wavBodyComplete } from "./fish";

/*
 * MiniMax speech adapter (ADR 0009 amendment 1: bench only). Shapes come from the official docs read on 2026-12-02;
 * see research_notes/voice-bench/minimax-api.md. Nothing here is wired to memorial playback (ADR 0011).
 */

export const MINIMAX_INTERNATIONAL_BASE_URL = "https://api.minimax.io";
export const MINIMAX_CHINA_BASE_URL = "https://api.minimaxi.com";
const ALLOWED_BASE_URLS: ReadonlySet<string> = new Set([MINIMAX_INTERNATIONAL_BASE_URL, MINIMAX_CHINA_BASE_URL]);

/** Quality tier. `speech-2.8-turbo` costs less per character and is the alternative for bench runs. */
export const MINIMAX_DEFAULT_TTS_MODEL = "speech-2.8-hd";
/** Docs allow up to 10,000 characters. This adapter stops at the same size as the memorial limit. */
export const MINIMAX_MAX_CHARS = 1500;
export const MINIMAX_CLONE_MIN_MS = 10_000;
export const MINIMAX_CLONE_MAX_MS = 300_000;
export const MINIMAX_CLONE_MAX_BYTES = 20 * 1024 * 1024;
/** Clone prompt audio must be under 8 seconds. */
export const MINIMAX_PROMPT_MAX_MS = 8_000;
const SAMPLE_RATE = 32_000;
const MP3_BITRATE = 128_000;

const UPLOAD_TIMEOUT_MS = 90_000;
const CLONE_TIMEOUT_MS = 90_000;
const TTS_TIMEOUT_MS = 30_000;
const SMALL_TIMEOUT_MS = 10_000;

/**
 * Host for MiniMax calls. Unset means the international host. Any other value is refused, because the bearer key
 * is sent to whatever host is configured.
 */
export function minimaxBaseUrl(env: Record<string, string | undefined> = process.env): string {
  const raw = env.MINIMAX_BASE_URL?.trim();
  if (!raw) return MINIMAX_INTERNATIONAL_BASE_URL;
  const normal = raw.replace(/\/+$/, "");
  if (!ALLOWED_BASE_URLS.has(normal)) {
    throw new VoiceError("not_configured", "MINIMAX_BASE_URL must be https://api.minimax.io or https://api.minimaxi.com");
  }
  return normal;
}

type Mapped = readonly [VoiceErrorCode, boolean];

/** `base_resp.status_code` values from the official error table. Unknown codes are non-retryable provider errors. */
const BASE_RESP: Readonly<Record<string, Mapped>> = {
  "1000": ["provider_error", true],
  "1001": ["timeout", true],
  "1002": ["rate_limited", true],
  "1004": ["auth", false],
  "1008": ["quota", false],
  "1013": ["provider_error", true],
  "1024": ["provider_error", true],
  "1026": ["invalid_request", false],
  "1027": ["invalid_request", false],
  "1033": ["provider_error", true],
  "1039": ["rate_limited", true],
  "1040": ["invalid_audio", false],
  "1041": ["rate_limited", true],
  "1042": ["invalid_request", false],
  "1043": ["invalid_audio", false],
  "1044": ["invalid_audio", false],
  "1045": ["rate_limited", true],
  "1046": ["invalid_request", false],
  "2013": ["invalid_request", false],
  "2014": ["invalid_request", false],
  "2022": ["capability", false],
  "2037": ["invalid_audio", false],
  "2038": ["capability", false],
  "2039": ["invalid_request", false],
  "2042": ["invalid_request", false],
  "2043": ["capability", false],
  "2045": ["rate_limited", true],
  "2046": ["rate_limited", true],
  "2047": ["rate_limited", true],
  "2048": ["invalid_audio", false],
  "2049": ["auth", false],
  "2051": ["invalid_audio", false],
  "2052": ["capability", false],
  "2053": ["quota", false],
  "2054": ["not_found", false],
  "2056": ["quota", false],
  "2061": ["capability", false],
  "2062": ["rate_limited", true],
  "2064": ["provider_error", true],
  "2066": ["timeout", true],
  "2067": ["quota", false],
  "2068": ["capability", false],
  "2069": ["capability", false],
  "2160": ["provider_error", true],
  "20132": ["invalid_audio", false],
};

export function classifyBaseResp(code: number): { code: VoiceErrorCode; retryable: boolean } {
  const hit = BASE_RESP[String(code)];
  return hit ? { code: hit[0], retryable: hit[1] } : { code: "provider_error", retryable: false };
}

/** MiniMax reports most failures as HTTP 200 with `base_resp`. Only the code is kept; the vendor message can echo input. */
export function baseRespError(body: unknown, requestId: string | null): VoiceError | null {
  if (!body || typeof body !== "object") return null;
  const br = (body as Record<string, unknown>).base_resp;
  if (!br || typeof br !== "object") return null;
  const code = Number((br as Record<string, unknown>).status_code);
  if (!Number.isInteger(code) || code === 0) return null;
  const c = classifyBaseResp(code);
  return new VoiceError(c.code, `minimax base_resp ${code}`, { retryable: c.retryable, vendorCode: String(code), requestId });
}

function bodyOrThrow(body: unknown, requestId: string | null): unknown {
  const e = baseRespError(body, requestId);
  if (e) throw e;
  return body;
}

/**
 * `file_id` and `prompt_audio` are int64 and can pass 2^53. They are read as digit strings so precision is kept, and
 * written back as bare JSON integers.
 */
const INT64_FIELD = /"(file_id|prompt_audio)"\s*:\s*(\d{1,25})(?=\s*[,}])/g;

async function readBody(res: Response, onInvalid: VoiceErrorCode): Promise<unknown> {
  const text = await res.text();
  try {
    return JSON.parse(text.replace(INT64_FIELD, '"$1":"$2"'));
  } catch {
    throw new VoiceError(onInvalid, "minimax returned a body that is not valid JSON", { retryable: onInvalid === "tts_truncated" });
  }
}

function encodeBody(body: Record<string, unknown>, rawIds: Record<string, string>): string {
  let text = JSON.stringify(body);
  for (const [key, id] of Object.entries(rawIds)) {
    if (!/^\d{1,25}$/.test(id)) throw new VoiceError("schema", "minimax file id is not numeric");
    text = text.replace(`"${key}":"${id}"`, `"${key}":${id}`);
  }
  return text;
}

const UploadResp = z.object({ file: z.object({ file_id: z.union([z.string(), z.number()]) }) });

function fileIdOf(body: unknown): string {
  const parsed = UploadResp.safeParse(body);
  if (!parsed.success) throw new VoiceError("schema", "minimax upload response failed validation");
  const id = String(parsed.data.file.file_id);
  if (!/^\d{1,25}$/.test(id)) throw new VoiceError("schema", "minimax file id is not numeric");
  return id;
}

/** Vietnamese-only letters: ă â đ ê ô ơ ư and the tone-marked Latin Extended Additional range. */
const VIETNAMESE_ONLY = /[ăâđêôơưĂÂĐÊÔƠƯẠ-ỹ]/u;

/** Heuristic for `language_boost` when the caller does not say. Plain-Latin Vietnamese without these letters is not detected. */
export function looksVietnamese(text: string): boolean {
  return VIETNAMESE_ONLY.test(text.normalize("NFC"));
}

function languageBoost(language: "en" | "vi" | "multi" | undefined): string | null {
  if (language === "vi") return "Vietnamese";
  if (language === "en") return "English";
  return null;
}

/** A label becomes the voice_id. Bench labels only: `pr-test-` or `bench-`, and the vendor's id rules. */
export function assertBenchVoiceId(label: string): void {
  if (!/^(pr-test|bench)-/.test(label)) {
    throw new VoiceError("invalid_request", "MiniMax voice labels start with pr-test- or bench-");
  }
  if (!/^[A-Za-z][A-Za-z0-9_-]{6,254}[A-Za-z0-9]$/.test(label)) {
    throw new VoiceError("invalid_request", "MiniMax voice_id is 8 to 256 characters: a letter first, then letters, digits, - or _, not ending in - or _");
  }
}

/** Joins mono WAV samples into one WAV, since the upload takes one file. Length and size limits are the caller's. */
function joinWav(samples: readonly AudioInput[], filename: string): { audio: AudioInput; durationMs: number } {
  if (samples.length === 0) throw new VoiceError("invalid_audio", "at least one sample is required");
  let rate = 0;
  const parts: Float32Array[] = [];
  for (const s of samples) {
    const parsed = parseWav(s.bytes, { minMs: 1, maxMs: MINIMAX_CLONE_MAX_MS, minRate: 8000, maxRate: 96_000, maxChannels: 1 });
    if (!parsed.ok) throw new VoiceError("invalid_audio", `sample rejected (${parsed.reason})`);
    if (rate !== 0 && parsed.wav.sampleRate !== rate) throw new VoiceError("invalid_audio", "samples must share one sample rate");
    rate = parsed.wav.sampleRate;
    parts.push(parsed.wav.samples);
  }
  const total = parts.reduce((n, p) => n + p.length, 0);
  const joined = new Float32Array(total);
  let offset = 0;
  for (const p of parts) {
    joined.set(p, offset);
    offset += p.length;
  }
  const durationMs = Math.round((total / rate) * 1000);
  const bytes = encodeWav(joined, rate);
  return { audio: { bytes, mime: "audio/wav", filename, durationMs }, durationMs };
}

/** Clone source: 10 seconds to 5 minutes, at most 20 MB, as one WAV. */
function cloneSource(samples: readonly AudioInput[]): AudioInput {
  const joined = joinWav(samples, "clone.wav");
  if (joined.durationMs < MINIMAX_CLONE_MIN_MS || joined.durationMs > MINIMAX_CLONE_MAX_MS) {
    throw new VoiceError("invalid_audio", "minimax clone audio must be 10 seconds to 5 minutes");
  }
  if (joined.audio.bytes.byteLength > MINIMAX_CLONE_MAX_BYTES) throw new VoiceError("invalid_audio", "minimax clone audio is over 20 MB");
  return joined.audio;
}

async function uploadFile(
  key: SpeechKey,
  purpose: "voice_clone" | "prompt_audio",
  audio: AudioInput,
  baseUrl: string,
  fetchImpl?: FetchLike,
): Promise<string> {
  const fd = new FormData();
  fd.append("purpose", purpose);
  fd.append("file", new Blob([audio.bytes as BlobPart], { type: audio.mime }), audio.filename);
  const { response, requestId } = await speechCall({
    key,
    baseUrl,
    path: "/v1/files/upload",
    method: "POST",
    body: fd,
    timeoutMs: UPLOAD_TIMEOUT_MS,
    fetchImpl,
  });
  return fileIdOf(bodyOrThrow(await readBody(response, "schema"), requestId));
}

export interface MiniMaxCloneOptions {
  baseUrl?: string;
  language?: "en" | "vi" | "multi";
  noiseReduction?: boolean;
  volumeNormalization?: boolean;
  /** Optional clone prompt: a sample under 8 seconds with its exact transcript, which must end in punctuation. */
  promptAudio?: { audio: AudioInput; transcript: string };
}

/**
 * Uploads the sample(s) with purpose `voice_clone`, then clones under `voiceId`. The voice exists at the vendor only
 * after a successful clone. An unused clone may be deleted by the vendor after 7 days (docs).
 */
export async function minimaxCreateVoice(
  key: SpeechKey,
  voiceId: string,
  samples: readonly AudioInput[],
  opts: MiniMaxCloneOptions = {},
  fetchImpl?: FetchLike,
): Promise<{ value: { voiceId: string }; requestId: string | null }> {
  assertBenchVoiceId(voiceId);
  const baseUrl = opts.baseUrl ?? MINIMAX_INTERNATIONAL_BASE_URL;
  const fileId = await uploadFile(key, "voice_clone", cloneSource(samples), baseUrl, fetchImpl);
  const body: Record<string, unknown> = {
    file_id: fileId,
    voice_id: voiceId,
    need_noise_reduction: opts.noiseReduction ?? false,
    need_volume_normalization: opts.volumeNormalization ?? false,
  };
  const rawIds: Record<string, string> = { file_id: fileId };
  if (opts.promptAudio) {
    const prompt = joinWav([opts.promptAudio.audio], "prompt.wav");
    if (prompt.durationMs >= MINIMAX_PROMPT_MAX_MS) throw new VoiceError("invalid_audio", "minimax clone prompt audio must be under 8 seconds");
    const transcript = opts.promptAudio.transcript.trim();
    if (!/[.!?。！？…]$/.test(transcript)) throw new VoiceError("invalid_request", "minimax prompt transcript must end with punctuation");
    const promptId = await uploadFile(key, "prompt_audio", prompt.audio, baseUrl, fetchImpl);
    body.clone_prompt = { prompt_audio: promptId, prompt_text: transcript };
    rawIds.prompt_audio = promptId;
  }
  const boost = languageBoost(opts.language);
  if (boost) body.language_boost = boost;
  const { response, requestId } = await speechCall({
    key,
    baseUrl,
    path: "/v1/voice_clone",
    method: "POST",
    headers: { "content-type": "application/json" },
    body: encodeBody(body, rawIds),
    timeoutMs: CLONE_TIMEOUT_MS,
    fetchImpl,
  });
  const parsed = bodyOrThrow(await readBody(response, "schema"), requestId);
  if (flaggedSensitive(parsed)) {
    throw new VoiceError("invalid_audio", "minimax flagged the clone audio as sensitive", { requestId });
  }
  return { value: { voiceId }, requestId };
}

/** `input_sensitive` is an object in the schema and `false` in the example. Fail closed on `true` or a non-zero type. */
function flaggedSensitive(body: unknown): boolean {
  if (!body || typeof body !== "object") return false;
  const v = (body as Record<string, unknown>).input_sensitive;
  if (v === true) return true;
  if (v && typeof v === "object") {
    const t = (v as Record<string, unknown>).type;
    return typeof t === "number" && t !== 0;
  }
  return false;
}

/** Idempotent. A voice the vendor no longer has (2054, or HTTP 404) counts as deleted. A 2042 is a different account's voice and is not treated as gone. */
export async function minimaxDeleteVoice(
  key: SpeechKey,
  voiceId: string,
  opts: { baseUrl?: string } = {},
  fetchImpl?: FetchLike,
): Promise<{ value: true; requestId: string | null }> {
  try {
    const { response, requestId } = await speechCall({
      key,
      baseUrl: opts.baseUrl ?? MINIMAX_INTERNATIONAL_BASE_URL,
      path: "/v1/delete_voice",
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ voice_type: "voice_cloning", voice_id: voiceId }),
      timeoutMs: SMALL_TIMEOUT_MS,
      fetchImpl,
    });
    bodyOrThrow(await readBody(response, "schema"), requestId);
    return { value: true, requestId };
  } catch (e) {
    if (e instanceof VoiceError && e.code === "not_found" && (e.vendorCode === "2054" || e.status === 404)) {
      return { value: true, requestId: e.requestId };
    }
    throw e;
  }
}

const ClonedList = z.object({ voice_cloning: z.array(z.object({ voice_id: z.string().min(1) })).optional() });

/** Cloned voices on this account. The vendor lists a clone only after it has been used for synthesis once. */
export async function minimaxListCloned(
  key: SpeechKey,
  opts: { baseUrl?: string } = {},
  fetchImpl?: FetchLike,
): Promise<{ value: string[]; requestId: string | null }> {
  const { response, requestId } = await speechCall({
    key,
    baseUrl: opts.baseUrl ?? MINIMAX_INTERNATIONAL_BASE_URL,
    path: "/v1/get_voice",
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ voice_type: "voice_cloning" }),
    timeoutMs: SMALL_TIMEOUT_MS,
    fetchImpl,
  });
  const parsed = ClonedList.safeParse(bodyOrThrow(await readBody(response, "schema"), requestId));
  if (!parsed.success) throw new VoiceError("schema", "minimax voice list failed validation");
  return { value: (parsed.data.voice_cloning ?? []).map((v) => v.voice_id), requestId };
}

export interface MiniMaxTtsOptions {
  baseUrl?: string;
  model?: string;
  /** WAV for the gate. MP3 for playback. */
  format?: "mp3" | "wav";
  language?: "en" | "vi";
  speed?: number;
}

const MIME_OUT = { mp3: "audio/mpeg", wav: "audio/wav" } as const;

const T2AResp = z.object({
  data: z.object({ audio: z.string().min(1), status: z.number().optional() }),
  extra_info: z.object({ audio_size: z.number().optional() }).optional(),
});

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function audioFromBody(body: unknown, format: "mp3" | "wav"): Uint8Array {
  const parsed = T2AResp.safeParse(body);
  if (!parsed.success) throw new VoiceError("schema", "minimax speech response failed validation");
  const { data, extra_info: info } = parsed.data;
  if (data.status !== undefined && data.status !== 2) {
    throw new VoiceError("tts_truncated", "minimax synthesis did not complete", { retryable: true });
  }
  const hex = data.audio;
  if (hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) throw new VoiceError("schema", "minimax audio is not hex");
  const bytes = hexToBytes(hex);
  if (info?.audio_size !== undefined && bytes.byteLength < info.audio_size) {
    throw new VoiceError("tts_truncated", "minimax returned fewer bytes than it declared", { retryable: true });
  }
  if (format === "wav") {
    const riff = bytes.byteLength >= 12 && String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF" && String.fromCharCode(...bytes.subarray(8, 12)) === "WAVE";
    if (!riff) throw new VoiceError("schema", "minimax wav output is not a RIFF/WAVE body");
    if (!wavBodyComplete(bytes)) throw new VoiceError("tts_truncated", "minimax wav body is shorter than its header", { retryable: true });
  } else if (bytes.byteLength < 64) {
    throw new VoiceError("schema", "minimax returned too little audio");
  }
  return bytes;
}

/** Non-streaming T2A v2. The request sends hex output and the response is decoded and checked. Streaming is not implemented. */
export async function minimaxTts(
  key: SpeechKey,
  voiceId: string,
  text: string,
  opts: MiniMaxTtsOptions = {},
  fetchImpl?: FetchLike,
): Promise<{ value: SynthesisOutput; requestId: string | null }> {
  const clean = text.normalize("NFC").trim();
  if (!clean) throw new VoiceError("invalid_request", "nothing to speak");
  if ([...clean].length > MINIMAX_MAX_CHARS) throw new VoiceError("invalid_request", "text is too long for minimax");
  if (!voiceId) throw new VoiceError("invalid_request", "voice id is required");
  const format = opts.format ?? "mp3";
  const language = opts.language ?? (looksVietnamese(clean) ? "vi" : undefined);
  const speed = Math.max(0.5, Math.min(2, opts.speed ?? 1));
  const body: Record<string, unknown> = {
    model: opts.model ?? MINIMAX_DEFAULT_TTS_MODEL,
    text: clean,
    stream: false,
    voice_setting: { voice_id: voiceId, speed, vol: 1, pitch: 0 },
    audio_setting: {
      sample_rate: SAMPLE_RATE,
      format,
      channel: 1,
      ...(format === "mp3" ? { bitrate: MP3_BITRATE } : {}),
    },
    output_format: "hex",
  };
  const boost = languageBoost(language);
  if (boost) body.language_boost = boost;
  const { response, requestId } = await speechCall({
    key,
    baseUrl: opts.baseUrl ?? MINIMAX_INTERNATIONAL_BASE_URL,
    path: "/v1/t2a_v2",
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    timeoutMs: TTS_TIMEOUT_MS,
    fetchImpl,
  });
  const bytes = audioFromBody(bodyOrThrow(await readBody(response, "tts_truncated"), requestId), format);
  return { value: { bytes, mime: MIME_OUT[format] }, requestId };
}

export interface MiniMaxProbe {
  /** False only when the key is refused. Other failures throw. */
  authenticated: boolean;
  clonedVoices: number | null;
  /**
   * Clone permission is not visible without a clone. Error 2038 means identity verification is missing. The probe
   * reports `unknown` until a clone has been attempted.
   */
  cloneVerified: "unknown";
}

/** Read-only capability probe (lists cloned voices). It never clones or synthesises, so it costs nothing. Tests use a mock fetch only. */
export async function minimaxProbe(
  key: SpeechKey,
  opts: { baseUrl?: string } = {},
  fetchImpl?: FetchLike,
): Promise<{ value: MiniMaxProbe; requestId: string | null }> {
  try {
    const { value, requestId } = await minimaxListCloned(key, opts, fetchImpl);
    return { value: { authenticated: true, clonedVoices: value.length, cloneVerified: "unknown" }, requestId };
  } catch (e) {
    if (e instanceof VoiceError && e.code === "auth") {
      return { value: { authenticated: false, clonedVoices: null, cloneVerified: "unknown" }, requestId: e.requestId };
    }
    throw e;
  }
}
