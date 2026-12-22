import { VoiceError } from "../errors";
import { classify } from "../http";
import type { SpeechKey } from "../keys";
import { COOL_SECONDS, type PoolDeps, type UsageStatus } from "../pool";
import {
  FISH_DEFAULT_MEMORIAL_MODEL,
  FISH_PCM_DEFAULT_SAMPLE_RATE,
  MEMORIAL_FISH_CHUNK_LENGTH,
  fishLatencyFor,
} from "./fish";

/** Fish Audio Live WebSocket TTS endpoint. */
export const FISH_WS_LIVE_URL = "wss://api.fish.audio/v1/tts/live";

/** Default minimum chunk length for Fish Live WebSocket TTS (starts audio sooner). */
export const FISH_WS_DEFAULT_MIN_CHUNK_LENGTH = 50;

const WS_TIMEOUT_MS = 30_000;
const WS_OPEN = 1;
const WS_CLOSING = 2;
const WS_CLOSED = 3;

export interface FishWebSocketEvent {
  data?: unknown;
  code?: number;
  reason?: string;
  message?: string;
  error?: unknown;
  /** Optional HTTP upgrade status code surfaced by WebSocket clients or test doubles. */
  status?: number;
  /** Optional Retry-After hint in seconds surfaced by WebSocket clients or test doubles. */
  retryAfterS?: number;
}

export interface FishWebSocketLike {
  readonly readyState: number;
  binaryType?: string;
  send(data: string | ArrayBufferLike | ArrayBufferView): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: "open" | "message" | "error" | "close", listener: (ev: FishWebSocketEvent) => void): void;
  removeEventListener(type: "open" | "message" | "error" | "close", listener: (ev: FishWebSocketEvent) => void): void;
}

export type FishWebSocketCtor = new (
  url: string,
  options?: { headers?: Record<string, string> },
) => FishWebSocketLike;

export interface FishTtsLiveWsOptions {
  /** Owning Fish Audio API key for this cloned voice. */
  key: SpeechKey;
  /** Vendor `reference_id` (cloned voice id). */
  voiceId: string;
  /** Verified sentence chunks to stream inside one Fish Live WS session (never logged). */
  chunks: Iterable<string> | AsyncIterable<string>;
  /** Fish model header; defaults to `FISH_DEFAULT_MEMORIAL_MODEL`. */
  model?: string;
  /** PCM sample rate in Hz; defaults to `FISH_PCM_DEFAULT_SAMPLE_RATE` (24000). */
  sampleRate?: number;
  /** `low` | `balanced` | `normal`; defaults to `fishLatencyFor(model)`. */
  latency?: "low" | "normal" | "balanced";
  /** Fish `chunk_length`, 100–300; defaults to `MEMORIAL_FISH_CHUNK_LENGTH` (100). */
  chunkLength?: number;
  /** Fish `min_chunk_length`; defaults to `50`. */
  minChunkLength?: number;
  /** Speech speed multiplier (clamped to 0.7–1.3); defaults to `1`. */
  speed?: number;
  /** Prosody volume offset in dB; defaults to `0`. */
  volume?: number;
  /** Context-aware text normalisation for numbers/dates; defaults to `true`. */
  normalize?: boolean;
  /** Vendor audio loudness normalisation (`prosody.normalize_loudness`); defaults to `true`. */
  normalizeLoudness?: boolean;
  temperature?: number;
  topP?: number;
  /** Connection and stream deadline in milliseconds; defaults to `30000`. */
  /** Deadline for the first audio byte only, when shorter than `timeoutMs`. */
  firstAudioMs?: number;
  timeoutMs?: number;
  /** Optional key-pool dependencies for cooling, inflight limits and usage metering. */
  pool?: PoolDeps;
  /** Max inflight requests for this key when `pool` is provided; defaults to `5`. */
  maxInflight?: number;
  /** Optional abort signal (e.g. barge-in or client disconnect). */
  signal?: AbortSignal;
  /** Override WebSocket endpoint URL; defaults to `FISH_WS_LIVE_URL`. */
  url?: string;
  /** Injectable WebSocket constructor for unit tests only. Strictly rejected in production (Invariant 8). */
  WebSocketImpl?: FishWebSocketCtor;
}

export interface FishTtsLiveWsResult {
  stream: AsyncIterable<Uint8Array>;
  sampleRate: number;
  ttfbMs: number;
  requestId: string | null;
}

const WS_INPUT_ERRORS = new Set(["invalid_audio", "invalid_request", "not_found", "schema", "wrong_language"]);

function isTestEnv(): boolean {
  return Boolean(process.env.VITEST) && process.env.NODE_ENV !== "production";
}

function wsUsageStatus(e: VoiceError): UsageStatus {
  if (e.code === "quota") return "QUOTA";
  if (e.code === "rate_limited") return "RATE_LIMITED";
  if (e.code === "auth") return "AUTH";
  return "ERROR";
}

async function coolWsKey(pool: PoolDeps, key: SpeechKey, e: VoiceError): Promise<void> {
  if (WS_INPUT_ERRORS.has(e.code)) return;
  const now = (pool.now ?? Date.now)();
  const secs =
    e.code === "rate_limited"
      ? Math.min(600, e.retryAfterS ?? COOL_SECONDS.rate)
      : e.code === "quota"
        ? COOL_SECONDS.quota
        : e.code === "auth"
          ? COOL_SECONDS.auth
          : e.code === "capability"
            ? COOL_SECONDS.capability
            : COOL_SECONDS.transient;
  await pool.state.cool(key.provider, key.fp, e.code === "auth" ? "all" : "tts", now + secs * 1000);
}

function isAsyncIterable(value: Iterable<string> | AsyncIterable<string>): value is AsyncIterable<string> {
  return typeof (value as AsyncIterable<string>)[Symbol.asyncIterator] === "function";
}

function resolveWebSocketCtor(injected?: FishWebSocketCtor): FishWebSocketCtor {
  if (injected) {
    if (!isTestEnv()) {
      throw new VoiceError("invalid_request", "mock WebSocket adapters are rejected in production");
    }
    return injected;
  }
  const nativeWs = (globalThis as { WebSocket?: unknown }).WebSocket;
  if (typeof nativeWs !== "function") {
    throw new VoiceError("not_configured", "WebSocket transport is unavailable");
  }
  return nativeWs as FishWebSocketCtor;
}

function parseHttpStatusFromText(text: unknown): number | null {
  if (typeof text !== "string" || !text) return null;
  const match = /\b(400|401|402|403|404|408|413|415|422|429|5\d{2})\b/.exec(text);
  if (match) return Number(match[1]);
  if (/rate[\s_-]?limit/i.test(text)) return 429;
  if (/unauthori[sz]ed|invalid[\s_-]?api[\s_-]?key/i.test(text)) return 401;
  if (/forbidden/i.test(text)) return 403;
  return null;
}

function extractStatusAndRetry(ev: unknown): { status: number | null; retryAfterS: number | null } {
  if (!ev || typeof ev !== "object") return { status: null, retryAfterS: null };
  const record = ev as Record<string, unknown>;
  const nested = record.error && typeof record.error === "object" ? (record.error as Record<string, unknown>) : null;
  let retryAfterS: number | null = null;
  for (const raw of [record.retryAfterS, record.retry_after, nested?.retryAfterS, nested?.retry_after]) {
    if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0) {
      retryAfterS = raw;
      break;
    }
  }
  for (const raw of [record.status, record.statusCode, nested?.status, nested?.statusCode]) {
    if (typeof raw === "number" && Number.isInteger(raw) && raw >= 400 && raw <= 599) {
      return { status: raw, retryAfterS };
    }
  }
  if (typeof record.code === "number" && record.code >= 4400 && record.code <= 4599) {
    return { status: record.code - 4000, retryAfterS };
  }
  for (const text of [record.message, record.reason, nested?.message]) {
    const parsed = parseHttpStatusFromText(text);
    if (parsed !== null) return { status: parsed, retryAfterS };
  }
  return { status: null, retryAfterS };
}

function classifyWsFailure(
  status: number | null,
  retryAfterS: number | null,
  phase: "before_audio" | "streaming",
): VoiceError {
  if (status !== null) {
    const headers = retryAfterS !== null ? new Headers({ "retry-after": String(retryAfterS) }) : new Headers();
    const mapped = classify(status, headers, null);
    return new VoiceError(mapped.code, `fish_audio ws ${status}`, {
      retryable: mapped.retryable,
      status,
      retryAfterS: mapped.retryAfterS,
    });
  }
  if (phase === "streaming") {
    return new VoiceError("tts_truncated", "fish ws stream failed before completion", { retryable: true });
  }
  return new VoiceError("provider_error", "fish ws stream failed before the first audio byte", { retryable: true });
}

type DecodedWsFrame =
  | { kind: "audio"; bytes: Uint8Array }
  | { kind: "finish" }
  | { kind: "error"; status: number | null; retryAfterS: number | null }
  | { kind: "malformed"; reason: string }
  | { kind: "ignore" };

function base64ToUint8Array(encoded: string): Uint8Array {
  const buf = Buffer.from(encoded, "base64");
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

async function decodeWsPayload(data: unknown): Promise<DecodedWsFrame> {
  if (data instanceof Uint8Array) {
    return data.byteLength > 0 ? { kind: "audio", bytes: data } : { kind: "ignore" };
  }
  if (data instanceof ArrayBuffer) {
    return data.byteLength > 0 ? { kind: "audio", bytes: new Uint8Array(data) } : { kind: "ignore" };
  }
  if (ArrayBuffer.isView(data)) {
    return data.byteLength > 0
      ? { kind: "audio", bytes: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) }
      : { kind: "ignore" };
  }
  if (typeof Blob !== "undefined" && data instanceof Blob) {
    const buf = await data.arrayBuffer();
    return buf.byteLength > 0 ? { kind: "audio", bytes: new Uint8Array(buf) } : { kind: "ignore" };
  }
  if (typeof data === "string") {
    let parsed: unknown;
    try {
      parsed = JSON.parse(data);
    } catch {
      return { kind: "malformed", reason: "fish ws returned malformed frame" };
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { kind: "malformed", reason: "fish ws returned non-object frame" };
    }
    const msg = parsed as Record<string, unknown>;
    if (typeof msg.event !== "string" || msg.event.length === 0) {
      return { kind: "malformed", reason: "fish ws frame missing event" };
    }
    const event = msg.event;
    if (event === "audio") {
      if (typeof msg.audio === "string") {
        if (msg.audio.length === 0) return { kind: "ignore" };
        const bytes = base64ToUint8Array(msg.audio);
        return bytes.byteLength > 0 ? { kind: "audio", bytes } : { kind: "ignore" };
      }
      if (msg.audio instanceof Uint8Array) {
        return msg.audio.byteLength > 0 ? { kind: "audio", bytes: msg.audio } : { kind: "ignore" };
      }
      if (Array.isArray(msg.audio)) {
        for (const item of msg.audio) {
          if (typeof item !== "number" || !Number.isInteger(item) || item < 0 || item > 255) {
            return { kind: "malformed", reason: "fish ws returned invalid audio payload" };
          }
        }
        return msg.audio.length > 0 ? { kind: "audio", bytes: Uint8Array.from(msg.audio as number[]) } : { kind: "ignore" };
      }
      if (msg.audio === undefined || msg.audio === null) {
        return { kind: "ignore" };
      }
      return { kind: "malformed", reason: "fish ws returned invalid audio payload" };
    }
    if (event === "finish") {
      return { kind: "finish" };
    }
    if (event === "error") {
      const { status, retryAfterS } = extractStatusAndRetry(msg);
      return { kind: "error", status, retryAfterS };
    }
    return { kind: "ignore" };
  }
  return { kind: "malformed", reason: "fish ws returned unsupported frame" };
}

function isSentenceEnding(text: string): boolean {
  return /[.!?…！？。]["”’»)\]]*$/u.test(text);
}

function unrefTimer(timer: ReturnType<typeof setTimeout>): void {
  if (typeof timer === "object" && timer !== null && "unref" in timer && typeof timer.unref === "function") {
    timer.unref();
  }
}

/**
 * Opens a single Fish Audio Live WebSocket TTS session (`wss://api.fish.audio/v1/tts/live`) for a stream
 * of verified sentence chunks, preserving intra-turn prosody continuity and yielding raw 16-bit signed LE
 * mono PCM frames (`Uint8Array`).
 *
 * Sends `{ event: "start", request }`, streams each verified chunk via `{ event: "text", text }`, sends
 * `{ event: "flush" }` immediately after chunk 0 so first audio starts without waiting for later chunks,
 * and finishes with `{ event: "stop" }`.
 *
 * Never logs API keys or spoken words (Invariant 7) and rejects injected WebSocket mocks in production
 * (Invariant 8).
 */
export async function fishTtsLiveWs(options: FishTtsLiveWsOptions): Promise<FishTtsLiveWsResult> {
  const WsCtor = resolveWebSocketCtor(options.WebSocketImpl);
  const voiceId = options.voiceId.trim();
  if (!voiceId) throw new VoiceError("invalid_request", "missing voice id");

  const sampleRate = options.sampleRate ?? FISH_PCM_DEFAULT_SAMPLE_RATE;
  if (!Number.isInteger(sampleRate) || sampleRate < 8_000 || sampleRate > 96_000) {
    throw new VoiceError("invalid_request", "invalid pcm sample rate");
  }
  const chunkLength = options.chunkLength ?? MEMORIAL_FISH_CHUNK_LENGTH;
  if (!Number.isInteger(chunkLength) || chunkLength < 100 || chunkLength > 300) {
    throw new VoiceError("invalid_request", "invalid fish chunk length");
  }
  const minChunkLength = options.minChunkLength ?? FISH_WS_DEFAULT_MIN_CHUNK_LENGTH;
  if (!Number.isInteger(minChunkLength) || minChunkLength < 1) {
    throw new VoiceError("invalid_request", "invalid fish min chunk length");
  }

  let syncChunks: string[] | null = null;
  if (!isAsyncIterable(options.chunks)) {
    syncChunks = [];
    for (const raw of options.chunks) {
      const clean = raw.normalize("NFC").trim();
      if (clean) syncChunks.push(clean);
    }
    if (syncChunks.length === 0) {
      throw new VoiceError("invalid_request", "nothing to speak");
    }
  }

  if (options.signal?.aborted) {
    throw new VoiceError("timeout", "fish ws stream aborted", { retryable: false });
  }

  const model = (options.model ?? FISH_DEFAULT_MEMORIAL_MODEL).trim();
  const latency = options.latency ?? fishLatencyFor(model);
  const speed = options.speed === undefined ? 1 : Math.max(0.7, Math.min(1.3, options.speed));
  const volume = options.volume ?? 0;
  const normalize = options.normalize ?? true;
  const normalizeLoudness = options.normalizeLoudness ?? true;
  const timeoutMs = Math.max(1_000, options.timeoutMs ?? WS_TIMEOUT_MS);
  const maxInflight = Math.max(1, options.maxInflight ?? 5);
  const url = options.url ?? FISH_WS_LIVE_URL;
  const { key, pool } = options;

  if (pool) {
    const now = (pool.now ?? Date.now)();
    const until = await pool.state.coolUntil(key.provider, key.fp, "tts");
    if (until) {
      throw new VoiceError("exhausted", "the voice account is resting", {
        retryable: true,
        retryAfterS: Math.max(1, Math.ceil((until - now) / 1000)),
      });
    }
    const acquired = await pool.state.acquire(key.provider, key.fp, maxInflight);
    if (!acquired) {
      throw new VoiceError("exhausted", "the voice account is at capacity", {
        retryable: true,
        retryAfterS: COOL_SECONDS.rate,
      });
    }
  }

  let released = false;
  const releasePool = async (): Promise<void> => {
    if (!pool || released) return;
    released = true;
    await pool.state.release(key.provider, key.fp);
  };

  const startedAt = Date.now();
  const startRequest: Record<string, unknown> = {
    text: "",
    format: "pcm",
    sample_rate: sampleRate,
    latency,
    chunk_length: chunkLength,
    min_chunk_length: minChunkLength,
    normalize,
    prosody: {
      speed,
      volume,
      normalize_loudness: normalizeLoudness,
    },
    reference_id: voiceId,
  };
  if (options.temperature !== undefined) startRequest.temperature = options.temperature;
  if (options.topP !== undefined) startRequest.top_p = options.topP;

  let ws: FishWebSocketLike;
  try {
    ws = new WsCtor(url, {
      headers: {
        Authorization: `Bearer ${key.secret}`,
        model,
      },
    });
    try {
      ws.binaryType = "arraybuffer";
    } catch {
      /* read-only in some test doubles */
    }
  } catch (err) {
    const { status, retryAfterS } = extractStatusAndRetry(err);
    const voiceErr = classifyWsFailure(status, retryAfterS, "before_audio");
    if (pool) {
      await pool.usage.record({
        provider: key.provider,
        keyFp: key.fp,
        feature: "tts",
        units: 0,
        unitKind: "characters",
        status: wsUsageStatus(voiceErr),
        requestId: null,
      });
      await coolWsKey(pool, key, voiceErr);
      await releasePool();
    }
    throw voiceErr;
  }

  const frames: Uint8Array[] = [];
  let waiter: (() => void) | null = null;
  let ended = false;
  let finishedCleanly = false;
  let aborted = false;
  let deadlineHit = false;
  let firstAudioSeen = false;
  let ttfbMs = 0;
  let totalUnits = 0;
  let fatalError: VoiceError | null = null;
  let messageChain: Promise<void> = Promise.resolve();

  const wake = () => {
    const cb = waiter;
    waiter = null;
    cb?.();
  };

  const safeClose = (code = 1000, reason?: string) => {
    try {
      if (ws.readyState !== WS_CLOSING && ws.readyState !== WS_CLOSED) {
        ws.close(code, reason);
      }
    } catch {
      /* socket already closed */
    }
  };

  const fail = (err: VoiceError) => {
    if (!fatalError && !finishedCleanly) {
      fatalError = err;
    }
    ended = true;
    safeClose(1000);
    wake();
  };

  const finish = () => {
    finishedCleanly = true;
    ended = true;
    safeClose(1000);
    wake();
  };

  const pumpChunks = async () => {
    let sent = 0;
    try {
      ws.send(JSON.stringify({ event: "start", request: startRequest }));
      const source: Iterable<string> | AsyncIterable<string> = syncChunks ?? options.chunks;
      if (isAsyncIterable(source)) {
        for await (const raw of source) {
          if (ended || aborted || ws.readyState !== WS_OPEN) return;
          const clean = raw.normalize("NFC").trim();
          if (!clean) continue;
          const wireText = sent === 0 ? clean : ` ${clean}`;
          totalUnits += [...clean].length;
          ws.send(JSON.stringify({ event: "text", text: wireText }));
          sent += 1;
          if (sent === 1) {
            // Flush immediately after chunk 0 so Fish emits first audio without waiting for later chunks.
            ws.send(JSON.stringify({ event: "flush" }));
          }
        }
      } else {
        const list = syncChunks ?? Array.from(source);
        for (let i = 0; i < list.length; i += 1) {
          const clean = list[i]!;
          if (ended || aborted || ws.readyState !== WS_OPEN) return;
          const wireText = i < list.length - 1 ? `${clean} ` : clean;
          totalUnits += [...clean].length;
          ws.send(JSON.stringify({ event: "text", text: wireText }));
          sent += 1;
          if (sent === 1 || (i < list.length - 1 && isSentenceEnding(clean))) {
            // Flush chunk 0 immediately for lowest TTFA, and flush only at sentence-ending boundaries (never mid-sentence clauses).
            ws.send(JSON.stringify({ event: "flush" }));
          }
        }
      }
      if (ended || aborted) return;
      if (sent === 0) {
        fail(new VoiceError("invalid_request", "nothing to speak"));
        return;
      }
      if (ws.readyState === WS_OPEN) {
        ws.send(JSON.stringify({ event: "stop" }));
      }
    } catch (err) {
      if (ended || aborted) return;
      const { status, retryAfterS } = extractStatusAndRetry(err);
      fail(classifyWsFailure(status, retryAfterS, firstAudioSeen ? "streaming" : "before_audio"));
    }
  };

  const onOpen = () => {
    if (ended || aborted) {
      safeClose(1000);
      return;
    }
    void pumpChunks();
  };

  const onMessage = (ev: FishWebSocketEvent) => {
    if (ended || aborted) return;
    messageChain = messageChain
      .then(async () => {
        if (ended || aborted) return;
        const decoded = await decodeWsPayload(ev.data);
        if (ended || aborted) return;
        if (decoded.kind === "audio") {
          if (!firstAudioSeen) {
            firstAudioSeen = true;
            ttfbMs = Date.now() - startedAt;
          }
          frames.push(decoded.bytes);
          wake();
        } else if (decoded.kind === "finish") {
          finish();
        } else if (decoded.kind === "error") {
          fail(classifyWsFailure(decoded.status, decoded.retryAfterS, firstAudioSeen ? "streaming" : "before_audio"));
        } else if (decoded.kind === "malformed") {
          fail(new VoiceError("schema", decoded.reason));
        }
      })
      .catch(() => {
        if (!ended && !aborted) {
          fail(classifyWsFailure(null, null, firstAudioSeen ? "streaming" : "before_audio"));
        }
      });
  };

  const onError = (ev: FishWebSocketEvent) => {
    if (ended || aborted) return;
    messageChain = messageChain.then(() => {
      if (ended || aborted) return;
      const { status, retryAfterS } = extractStatusAndRetry(ev);
      fail(classifyWsFailure(status, retryAfterS, firstAudioSeen ? "streaming" : "before_audio"));
    });
  };

  const onClose = (ev: FishWebSocketEvent) => {
    if (ended || aborted) return;
    messageChain = messageChain.then(() => {
      if (ended || aborted) return;
      const closeCode = typeof ev.code === "number" ? ev.code : 1000;
      const { status, retryAfterS } = extractStatusAndRetry(ev);
      if (status !== null) {
        fail(classifyWsFailure(status, retryAfterS, firstAudioSeen ? "streaming" : "before_audio"));
        return;
      }
      if (closeCode === 1000 && firstAudioSeen) {
        finish();
        return;
      }
      if (closeCode === 1000 && !firstAudioSeen) {
        fail(new VoiceError("schema", "fish ws stream returned no audio"));
        return;
      }
      fail(classifyWsFailure(null, null, firstAudioSeen ? "streaming" : "before_audio"));
    });
  };

  ws.addEventListener("open", onOpen);
  ws.addEventListener("message", onMessage);
  ws.addEventListener("error", onError);
  ws.addEventListener("close", onClose);

  const detachListeners = () => {
    ws.removeEventListener("open", onOpen);
    ws.removeEventListener("message", onMessage);
    ws.removeEventListener("error", onError);
    ws.removeEventListener("close", onClose);
  };

  let returnedToCaller = false;
  let consumed = false;

  const onAbort = () => {
    aborted = true;
    ended = true;
    safeClose(1000, "aborted");
    wake();
    if (returnedToCaller && !consumed) {
      clearTimeout(deadlineTimer);
      detachListeners();
      void releasePool();
    }
  };
  if (options.signal) {
    if (options.signal.aborted) {
      onAbort();
    } else {
      options.signal.addEventListener("abort", onAbort, { once: true });
    }
  }

  const deadlineTimer = setTimeout(() => {
    deadlineHit = true;
    if (firstAudioSeen) {
      fail(new VoiceError("tts_truncated", "fish ws stream stopped before the end of the audio", { retryable: true }));
    } else {
      fail(new VoiceError("timeout", "fish ws stream timed out before the first audio byte", { retryable: true }));
    }
  }, timeoutMs);
  unrefTimer(deadlineTimer);
  const firstAudioTimer =
    options.firstAudioMs !== undefined && options.firstAudioMs < timeoutMs
      ? setTimeout(() => {
          if (!firstAudioSeen) fail(new VoiceError("timeout", "fish ws stream timed out before the first audio byte", { retryable: true }));
        }, options.firstAudioMs)
      : null;
  if (firstAudioTimer) unrefTimer(firstAudioTimer);

  // If the WebSocket implementation opened synchronously before listener registration, start immediately.
  if (ws.readyState === WS_OPEN) {
    onOpen();
  }

  const waitNext = (): Promise<void> => {
    if (frames.length > 0 || ended || aborted) return Promise.resolve();
    return new Promise<void>((resolve) => {
      waiter = resolve;
    });
  };

  // Await the first audio frame so ttfbMs is accurate and pre-first-byte errors reject directly.
  while (frames.length === 0 && !ended && !aborted) {
    await waitNext();
  }
  if (firstAudioTimer) clearTimeout(firstAudioTimer);

  if (frames.length === 0) {
    clearTimeout(deadlineTimer);
    options.signal?.removeEventListener("abort", onAbort);
    detachListeners();
    safeClose(1000);

    const err = aborted
      ? new VoiceError("timeout", "fish ws stream aborted", { retryable: false })
      : deadlineHit
        ? new VoiceError("timeout", "fish ws stream timed out before the first audio byte", { retryable: true })
        : (fatalError ?? new VoiceError("schema", "fish ws stream returned no audio"));

    if (pool) {
      if (!aborted) {
        await pool.usage.record({
          provider: key.provider,
          keyFp: key.fp,
          feature: "tts",
          units: 0,
          unitKind: "characters",
          status: wsUsageStatus(err),
          requestId: null,
        });
        await coolWsKey(pool, key, err);
      }
      await releasePool();
    }
    throw err;
  }

  returnedToCaller = true;
  const stream: AsyncIterable<Uint8Array> = {
    async *[Symbol.asyncIterator](): AsyncIterator<Uint8Array> {
      if (consumed) {
        throw new VoiceError("invalid_request", "fish ws stream has already been consumed");
      }
      consumed = true;
      let streamError: VoiceError | null = null;
      try {
        while (true) {
          while (frames.length > 0) {
            if (aborted) return;
            const next = frames.shift()!;
            yield next;
          }
          if (aborted) return;
          if (ended) {
            if (fatalError) {
              streamError = fatalError;
              throw fatalError;
            }
            break;
          }
          await waitNext();
        }
      } catch (err) {
        if (aborted) return;
        if (err instanceof VoiceError) {
          streamError = err;
          throw err;
        }
        streamError = new VoiceError("tts_truncated", "fish ws stream failed before completion", { retryable: true });
        throw streamError;
      } finally {
        clearTimeout(deadlineTimer);
        options.signal?.removeEventListener("abort", onAbort);
        detachListeners();
        safeClose(1000);
        if (pool) {
          if (streamError) {
            await pool.usage.record({
              provider: key.provider,
              keyFp: key.fp,
              feature: "tts",
              units: 0,
              unitKind: "characters",
              status: wsUsageStatus(streamError),
              requestId: null,
            });
            await coolWsKey(pool, key, streamError);
          } else if (!aborted) {
            await pool.usage.record({
              provider: key.provider,
              keyFp: key.fp,
              feature: "tts",
              units: totalUnits,
              unitKind: "characters",
              status: "OK",
              requestId: null,
            });
          }
          await releasePool();
        }
      }
    },
  };

  return {
    stream,
    sampleRate,
    ttfbMs,
    requestId: null,
  };
}
