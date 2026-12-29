import { keysFor, voiceSettings, type VoiceDeps } from "./config";
import { VoiceError, type VoiceErrorCode } from "./errors";
import { isMemorialSlot } from "./keys";
import { runPinned, type PoolDeps, type UsageEvent } from "./pool";
import { elevenTts } from "./providers/elevenlabs";
import {
  FISH_PCM_DEFAULT_SAMPLE_RATE,
  assertMemorialFishModel,
  fishLatencyFor,
  fishTts,
  fishTtsPcmStream,
  memorialFishPlayback,
  type FishTtsPcmStreamResult,
} from "./providers/fish";
import { fishTtsLiveWs, type FishWebSocketCtor } from "./providers/fish-ws";
import { minimaxBaseUrl, minimaxTts } from "./providers/minimax";
import { SENTENCE_GAP_MS, type SpeechChunk } from "./sentences";
import type { KeyScope } from "./state";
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
                  ...(opts.format === "wav" ? { format: "wav" as const } : {}),
                },
                deps.fetchImpl,
              ),
      });
    },
  };
}

export interface SynthesiseSpokenPcmLiveOptions {
  deps: VoiceDeps;
  ref: VoiceRef;
  /** Ordered breath-group or sentence chunks to stream inside a single utterance (never logged). */
  chunks: readonly (SpeechChunk | string)[];
  /** `memorial` enforces memorial Fish model and memorial key slot (ADR 0011). Defaults to `"memorial"`. */
  audience?: "memorial" | "bench";
  /** Fish model id; defaults to `voiceSettings(env).fishTtsModel`. */
  model?: string;
  /** PCM sample rate in Hz; defaults to `FISH_PCM_DEFAULT_SAMPLE_RATE` (24000). */
  sampleRate?: number;
  /** Prosody speed multiplier (clamped to 0.7–1.3); defaults to `1`. */
  speed?: number;
  /** Context-aware text normalisation for numbers/dates; defaults to `true`. */
  normalize?: boolean;
  /** Vendor audio loudness normalisation (`prosody.normalize_loudness`); defaults to `true`. */
  normalizeLoudness?: boolean;
  /** Attempt Fish Live WebSocket before falling back to HTTP PCM streaming. Defaults to `true` unless `FISH_AUDIO_LIVE_WS=0`. */
  preferWebSocket?: boolean;
  /** Connection/stream timeout in milliseconds; forwarded to Fish WS and HTTP transports. */
  timeoutMs?: number;
  /** Optional abort signal (barge-in or client disconnect). */
  signal?: AbortSignal;
  /** Injectable WebSocket constructor for unit tests only. Rejected in production (Invariant 8). */
  WebSocketImpl?: FishWebSocketCtor;
}

export interface SynthesiseSpokenPcmLiveResult extends FishTtsPcmStreamResult {
  transport: "ws" | "http";
}

/** Pre-first-byte WebSocket errors eligible for transparent fallback to HTTP `fishTtsPcmStream`. */
const WS_FALLBACK_CODES = new Set<VoiceErrorCode>([
  "not_configured",
  "provider_error",
  "timeout",
  "schema",
  "capability",
]);

/**
 * Off unless asked for. Measured 2026-12-22 on the live service: the socket never sent audio and every uncached clip
 * waited out its 30 s deadline before HTTP answered in 567 ms. Fish's live endpoint speaks MessagePack in both directions
 * and `fish-ws.ts` still sends JSON and reads binary frames as raw PCM, so it must not be the default until it is ported
 * and checked against the real service.
 */
function isLiveWsEnabled(env: Record<string, string | undefined>, preferWebSocket?: boolean): boolean {
  if (preferWebSocket !== undefined) return preferWebSocket;
  const flag = env.FISH_AUDIO_LIVE_WS?.trim().toLowerCase();
  return flag === "1" || flag === "true" || flag === "on";
}

/** How long the socket may stay silent before the HTTP stream takes over. A listener must never wait out a dead socket. */
const WS_FIRST_AUDIO_MS = 3_000;

function normaliseLiveChunks(chunks: readonly (SpeechChunk | string)[]): SpeechChunk[] {
  const out: SpeechChunk[] = [];
  for (const item of chunks) {
    const rawText = typeof item === "string" ? item : item.text;
    const text = rawText.normalize("NFC").trim();
    if (!text) continue;
    if ([...text].length > MAX_SYNTHESIS_CHARS) {
      throw new VoiceError("invalid_request", "text is too long to speak");
    }
    if (typeof item === "string") {
      out.push({ text, after: "sentence", gapAfterMs: SENTENCE_GAP_MS });
    } else {
      out.push({ text, after: item.after, gapAfterMs: Math.max(0, item.gapAfterMs) });
    }
  }
  if (out.length === 0) {
    throw new VoiceError("invalid_request", "nothing to speak");
  }
  const last = out[out.length - 1]!;
  out[out.length - 1] = { text: last.text, after: null, gapAfterMs: 0 };
  return out;
}

/**
 * Streams raw 16-bit signed LE mono PCM for an ordered sequence of verified breath-group chunks.
 *
 * When Fish Live WebSocket is enabled and available, opens ONE `fishTtsLiveWs` session and sends all
 * breath-group chunks with `flush` boundaries for continuous prosody and lower time-to-first-audio.
 * If the WebSocket fails or rejects *before* emitting any PCM byte with a transport/WS error, falls back
 * transparently to HTTP `fishTtsPcmStream`. Once a PCM byte has been emitted, errors propagate directly
 * with no fallback to avoid audio corruption.
 */
export async function synthesiseSpokenPcmLive(
  opts: SynthesiseSpokenPcmLiveOptions,
): Promise<SynthesiseSpokenPcmLiveResult> {
  const { deps, ref } = opts;
  const speechChunks = normaliseLiveChunks(opts.chunks);
  if (ref.provider !== "fish_audio") {
    throw new VoiceError("not_configured", "live pcm streaming requires a fish voice");
  }

  const env = deps.env ?? process.env;
  const settings = voiceSettings(env);
  const audience = opts.audience ?? "memorial";
  const model = (opts.model ?? settings.fishTtsModel).trim();
  const key = keysFor("fish_audio", "any", deps).find((k) => k.fp === ref.keyFp);
  if (!key) {
    throw new VoiceError("not_configured", "the account that holds this voice is not configured");
  }
  if (audience === "memorial") {
    assertMemorialFishModel(model, env);
    if (!isMemorialSlot(key.slot, env.FISH_AUDIO_MEMORIAL_KEY_INDEXES)) {
      throw new VoiceError("not_configured", "this fish key is bench-only");
    }
  }

  const sampleRate = opts.sampleRate ?? FISH_PCM_DEFAULT_SAMPLE_RATE;
  const speed = opts.speed === undefined ? 1 : Math.max(0.7, Math.min(1.3, opts.speed));
  const playback = audience === "memorial" ? memorialFishPlayback(speed, model) : null;
  const latency = playback ? playback.latency : fishLatencyFor(model);
  const chunkLength = playback?.chunkLength ?? undefined;
  const normalize = opts.normalize ?? true;
  const normalizeLoudness = opts.normalizeLoudness ?? true;

  if (opts.signal?.aborted) {
    throw new VoiceError("timeout", "fish pcm stream aborted", { retryable: false });
  }

  const wsImpl = opts.WebSocketImpl ?? deps.webSocketImpl;
  const wsAvailable = Boolean(wsImpl) || typeof (globalThis as { WebSocket?: unknown }).WebSocket === "function";

  if (isLiveWsEnabled(env, opts.preferWebSocket) && wsAvailable) {
    let wsAudioReady = false;
    const deferred: {
      cool: { provider: "fish_audio" | "elevenlabs" | "minimax"; fp: string; scope: KeyScope; untilMs: number } | null;
      usage: UsageEvent | null;
    } = { cool: null, usage: null };

    // Defer pre-first-byte cooling/error metering so a WS-only transport failure can fall back to HTTP on the same key.
    const wsPool: PoolDeps = {
      now: deps.now,
      state: {
        coolUntil: (p, fp, scope) => deps.state.coolUntil(p, fp, scope),
        acquire: (p, fp, max) => deps.state.acquire(p, fp, max),
        release: (p, fp) => deps.state.release(p, fp),
        getFact: (p, fp, name) => deps.state.getFact(p, fp, name),
        setFact: (p, fp, name, value, ttlSeconds) => deps.state.setFact(p, fp, name, value, ttlSeconds),
        cool: async (p, fp, scope, untilMs) => {
          if (!wsAudioReady) {
            deferred.cool = { provider: p, fp, scope, untilMs };
            return;
          }
          await deps.state.cool(p, fp, scope, untilMs);
        },
      },
      usage: {
        record: async (event) => {
          if (!wsAudioReady && event.status !== "OK") {
            deferred.usage = event;
            return;
          }
          await deps.usage.record(event);
        },
      },
    };

    try {
      const wsRes = await fishTtsLiveWs({
        key,
        voiceId: ref.voiceId,
        chunks: speechChunks.map((chunk) => chunk.text),
        model,
        sampleRate,
        latency,
        ...(chunkLength !== undefined ? { chunkLength } : {}),
        speed,
        normalize,
        normalizeLoudness,
        ...(opts.timeoutMs !== undefined ? { timeoutMs: opts.timeoutMs } : {}),
        firstAudioMs: WS_FIRST_AUDIO_MS,
        pool: wsPool,
        maxInflight: settings.fishMaxInflight,
        signal: opts.signal,
        ...(wsImpl ? { WebSocketImpl: wsImpl } : {}),
      });
      // First PCM frame is already buffered; from this point on no HTTP fallback is permitted.
      wsAudioReady = true;
      return { ...wsRes, transport: "ws" };
    } catch (err) {
      const canFallback =
        !opts.signal?.aborted &&
        err instanceof VoiceError &&
        WS_FALLBACK_CODES.has(err.code);
      if (!canFallback) {
        if (deferred.usage) await deps.usage.record(deferred.usage);
        if (deferred.cool) {
          await deps.state.cool(deferred.cool.provider, deferred.cool.fp, deferred.cool.scope, deferred.cool.untilMs);
        }
        throw err;
      }
      // Pre-first-byte WS failure: fall through transparently to HTTP PCM streaming.
    }
  }

  const openHttpChunk = (text: string) =>
    fishTtsPcmStream({
      key,
      voiceId: ref.voiceId,
      text,
      model,
      sampleRate,
      latency,
      ...(chunkLength !== undefined ? { chunkLength } : {}),
      speed,
      normalize,
      normalizeLoudness,
      ...(opts.timeoutMs !== undefined ? { timeoutMs: opts.timeoutMs } : {}),
      pool: deps,
      maxInflight: settings.fishMaxInflight,
      signal: opts.signal,
      fetchImpl: deps.fetchImpl,
    });

  const firstOpened = await openHttpChunk(speechChunks[0]!.text);
  if (speechChunks.length === 1) {
    return { ...firstOpened, transport: "http" };
  }

  const outSampleRate = firstOpened.sampleRate;
  let consumed = false;
  const stream: AsyncIterable<Uint8Array> = {
    async *[Symbol.asyncIterator](): AsyncIterator<Uint8Array> {
      if (consumed) throw new VoiceError("invalid_request", "fish pcm stream has already been consumed");
      consumed = true;
      for (let idx = 0; idx < speechChunks.length; idx += 1) {
        if (opts.signal?.aborted) return;
        if (idx > 0) {
          const gapMs = speechChunks[idx - 1]?.gapAfterMs ?? 0;
          if (gapMs > 0) {
            const gapSamples = Math.round((gapMs / 1000) * outSampleRate);
            if (gapSamples > 0) yield new Uint8Array(gapSamples * 2);
          }
        }
        const opened = idx === 0 ? firstOpened : await openHttpChunk(speechChunks[idx]!.text);
        for await (const frame of opened.stream) {
          if (opts.signal?.aborted) return;
          if (frame.byteLength > 0) yield frame;
        }
      }
    },
  };

  return {
    stream,
    sampleRate: outSampleRate,
    ttfbMs: firstOpened.ttfbMs,
    requestId: firstOpened.requestId,
    transport: "http",
  };
}
