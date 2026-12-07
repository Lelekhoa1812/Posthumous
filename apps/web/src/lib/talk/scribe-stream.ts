/**
 * Browser WebSocket client for ElevenLabs Scribe v2 Realtime (`scribe_v2_realtime`).
 *
 * Streams 16 kHz mono Float32 frames as 100 ms Int16 LE base64 `input_audio_chunk` messages
 * using manual commit so the local Endpointer + Smart Turn verdict decides when a grieving
 * pause ends. Never logs audio bytes or transcript text (Invariant 7).
 */

export const SCRIBE_SAMPLE_RATE = 16_000;
export const SCRIBE_CHUNK_MS = 100;
/** 100 ms of 16 kHz mono PCM = 1,600 samples (3,200 bytes as Int16 LE). */
export const SCRIBE_CHUNK_SAMPLES = (SCRIBE_SAMPLE_RATE * SCRIBE_CHUNK_MS) / 1000;
export const SCRIBE_DEFAULT_COMMIT_TIMEOUT_MS = 2_500;
/** Cap outbound queue while connecting (60 s of 100 ms chunks) to bound memory if WS stalls. */
const MAX_QUEUED_MESSAGES = 600;

const WS_CONNECTING = 0;
const WS_OPEN = 1;

export interface ScribeSocketLike {
  readonly readyState: number;
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onclose: ((event: { code?: number; reason?: string }) => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

export type ScribeSocketConstructor = new (url: string) => ScribeSocketLike;

export type ScribeLocale = "en" | "vi" | "auto";

export type ScribeStreamOptions = {
  token: string;
  locale: ScribeLocale;
  /** Maximum time to wait for `committed_transcript` after `commit()`. */
  commitTimeoutMs?: number;
  /** Invoked when the socket closes or encounters a transport/server error. */
  onClose?: () => void;
  /** Injectable WebSocket constructor for unit tests only (Invariant 8). Rejected in production. */
  WebSocketImpl?: ScribeSocketConstructor;
};

export interface ScribeStream {
  /** Buffers 16 kHz mono Float32 samples and sends 100 ms Int16 LE base64 chunks. */
  pushAudio(samples: Float32Array): void;
  /**
   * Flushes any trailing buffered PCM samples, sends a manual commit chunk, and resolves
   * with the committed transcript text. Resolves `null` on timeout, disconnect, error, or
   * if no audio was sent — signalling the caller to fall back to batch WAV transcription.
   */
  commit(): Promise<string | null>;
  /** Registers a listener for live `partial_transcript` updates. Returns an unsubscribe callback. */
  onPartial(cb: (text: string) => void): () => void;
  /** True while the WebSocket is connecting or open and has not failed. */
  isUsable(): boolean;
  /** Closes the WebSocket cleanly and resolves any pending commit with `null`. */
  close(): void;
}

const SERVER_ERROR_TYPES = new Set([
  "error",
  "auth_error",
  "quota_exceeded",
  "rate_limited",
  "commit_throttled",
  "input_error",
  "transcriber_error",
  "unaccepted_terms",
  "queue_overflow",
  "chunk_size_exceeded",
]);

/** Builds the ElevenLabs Scribe v2 Realtime WebSocket URL with manual commit strategy. Omits `language_code` when `locale === "auto"` for bilingual auto-detect. */
export function buildScribeStreamUrl(token: string, locale: ScribeLocale): string {
  const params = new URLSearchParams({
    model_id: "scribe_v2_realtime",
    token,
  });
  if (locale !== "auto") {
    params.set("language_code", locale);
  }
  params.set("audio_format", "pcm_16000");
  params.set("commit_strategy", "manual");
  return `wss://api.elevenlabs.io/v1/speech-to-text/realtime?${params.toString()}`;
}

/** Converts mono Float32 samples in [-1, 1] into little-endian signed 16-bit PCM bytes. */
export function float32ToInt16Le(samples: Float32Array): Uint8Array {
  const bytes = new Uint8Array(samples.length * 2);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < samples.length; i += 1) {
    const raw = samples[i] ?? 0;
    const finite = Number.isFinite(raw) ? raw : 0;
    const clamped = Math.max(-1, Math.min(1, finite));
    const value = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    view.setInt16(i * 2, Math.max(-32768, Math.min(32767, value)), true);
  }
  return bytes;
}

/** Encodes raw bytes to standard base64 without overflowing the call stack on large buffers. */
export function bytesToBase64(bytes: Uint8Array): string {
  if (bytes.length === 0) return "";
  const SLICE = 8192;
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += SLICE) {
    const end = Math.min(offset + SLICE, bytes.length);
    let part = "";
    for (let i = offset; i < end; i += 1) {
      part += String.fromCharCode(bytes[i]!);
    }
    binary += part;
  }
  return btoa(binary);
}

/** Encodes mono 16 kHz Float32 samples as Int16 LE base64 ready for Scribe `input_audio_chunk`. */
export function float32ToPcm16Base64(samples: Float32Array): string {
  return bytesToBase64(float32ToInt16Le(samples));
}

function resolveSocketCtor(injected?: ScribeSocketConstructor): ScribeSocketConstructor {
  if (injected) {
    if (typeof process !== "undefined" && process.env?.NODE_ENV === "production") {
      throw new Error("mock WebSocket adapters are rejected in production");
    }
    return injected;
  }
  if (typeof globalThis.WebSocket !== "function") {
    throw new Error("WebSocket is not available in this environment");
  }
  return globalThis.WebSocket as unknown as ScribeSocketConstructor;
}

export function createScribeStream(options: ScribeStreamOptions): ScribeStream {
  const SocketCtor = resolveSocketCtor(options.WebSocketImpl);
  const commitTimeoutMs = options.commitTimeoutMs ?? SCRIBE_DEFAULT_COMMIT_TIMEOUT_MS;
  const url = buildScribeStreamUrl(options.token, options.locale);
  const ws = new SocketCtor(url);

  const partialListeners = new Set<(text: string) => void>();
  const pendingBuffers: Float32Array[] = [];
  let pendingSamples = 0;
  const outboundQueue: string[] = [];
  let closed = false;
  let failed = false;
  let audioPushedSinceCommit = false;
  let closeNotified = false;

  let pendingCommit: {
    resolve: (text: string | null) => void;
    timer: ReturnType<typeof setTimeout>;
  } | null = null;

  function notifyClosed(): void {
    if (closeNotified) return;
    closeNotified = true;
    options.onClose?.();
  }

  function settleCommit(value: string | null): void {
    const active = pendingCommit;
    if (!active) return;
    pendingCommit = null;
    clearTimeout(active.timer);
    active.resolve(value);
  }

  function failStream(): void {
    if (failed) return;
    failed = true;
    pendingBuffers.length = 0;
    pendingSamples = 0;
    outboundQueue.length = 0;
    settleCommit(null);
    notifyClosed();
  }

  function sendPayload(payload: Record<string, unknown>): boolean {
    if (closed || failed) return false;
    const serialised = JSON.stringify(payload);
    if (ws.readyState === WS_OPEN) {
      try {
        ws.send(serialised);
        return true;
      } catch {
        failStream();
        return false;
      }
    }
    if (ws.readyState === WS_CONNECTING) {
      if (outboundQueue.length >= MAX_QUEUED_MESSAGES) {
        failStream();
        return false;
      }
      outboundQueue.push(serialised);
      return true;
    }
    failStream();
    return false;
  }

  function drainSamples(count: number): Float32Array {
    const out = new Float32Array(count);
    let written = 0;
    while (written < count && pendingBuffers.length > 0) {
      const head = pendingBuffers[0]!;
      const needed = count - written;
      if (head.length <= needed) {
        out.set(head, written);
        written += head.length;
        pendingBuffers.shift();
      } else {
        out.set(head.subarray(0, needed), written);
        pendingBuffers[0] = head.subarray(needed);
        written += needed;
      }
    }
    pendingSamples -= written;
    return out;
  }

  function emitAudioChunk(samples: Float32Array): boolean {
    if (samples.length === 0) return true;
    audioPushedSinceCommit = true;
    return sendPayload({
      message_type: "input_audio_chunk",
      audio_base_64: float32ToPcm16Base64(samples),
      commit: false,
      sample_rate: SCRIBE_SAMPLE_RATE,
    });
  }

  ws.onopen = () => {
    if (closed || failed) return;
    while (outboundQueue.length > 0) {
      const next = outboundQueue.shift()!;
      try {
        ws.send(next);
      } catch {
        failStream();
        return;
      }
    }
  };

  ws.onmessage = (event) => {
    if (closed || failed) return;
    if (typeof event.data !== "string") return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(event.data);
    } catch {
      return;
    }
    if (!parsed || typeof parsed !== "object") return;
    const msg = parsed as { message_type?: unknown; text?: unknown };
    if (typeof msg.message_type !== "string") return;

    if (msg.message_type === "partial_transcript" && typeof msg.text === "string") {
      for (const listener of partialListeners) {
        listener(msg.text);
      }
      return;
    }

    if (msg.message_type === "committed_transcript" && typeof msg.text === "string") {
      settleCommit(msg.text.trim());
      return;
    }

    if (msg.message_type === "insufficient_audio_activity") {
      // Benign empty commit (silence or brief breath): settle cleanly without failing/closing WS or triggering cooldown.
      settleCommit("");
      return;
    }

    if (SERVER_ERROR_TYPES.has(msg.message_type)) {
      failStream();
      try {
        if (ws.readyState === WS_CONNECTING || ws.readyState === WS_OPEN) ws.close(1000, "client_error_close");
      } catch {
        /* ignore close errors */
      }
    }
  };

  ws.onerror = () => {
    failStream();
  };

  ws.onclose = () => {
    closed = true;
    failStream();
  };

  return {
    pushAudio(samples: Float32Array) {
      if (closed || failed || samples.length === 0) return;
      pendingBuffers.push(samples);
      pendingSamples += samples.length;
      while (pendingSamples >= SCRIBE_CHUNK_SAMPLES) {
        const chunk = drainSamples(SCRIBE_CHUNK_SAMPLES);
        if (!emitAudioChunk(chunk)) break;
      }
    },

    commit(): Promise<string | null> {
      // Cancel any superseded commit so promises never leak.
      settleCommit(null);
      if (closed || failed) return Promise.resolve(null);

      // Flush any remaining partial (< 100 ms) samples before sending the manual commit.
      if (pendingSamples > 0) {
        const tail = drainSamples(pendingSamples);
        if (!emitAudioChunk(tail)) return Promise.resolve(null);
      }

      if (!audioPushedSinceCommit) {
        return Promise.resolve(null);
      }
      audioPushedSinceCommit = false;

      const sent = sendPayload({
        message_type: "input_audio_chunk",
        audio_base_64: "",
        commit: true,
        sample_rate: SCRIBE_SAMPLE_RATE,
      });
      if (!sent) return Promise.resolve(null);

      return new Promise<string | null>((resolve) => {
        const timer = setTimeout(() => {
          settleCommit(null);
        }, commitTimeoutMs);
        pendingCommit = { resolve, timer };
      });
    },

    onPartial(cb: (text: string) => void): () => void {
      partialListeners.add(cb);
      return () => {
        partialListeners.delete(cb);
      };
    },

    isUsable(): boolean {
      return !closed && !failed && (ws.readyState === WS_CONNECTING || ws.readyState === WS_OPEN);
    },

    close(): void {
      if (closed) return;
      closed = true;
      pendingBuffers.length = 0;
      pendingSamples = 0;
      outboundQueue.length = 0;
      partialListeners.clear();
      settleCommit(null);
      try {
        if (ws.readyState === WS_CONNECTING || ws.readyState === WS_OPEN) {
          ws.close(1000, "client_close");
        }
      } catch {
        /* ignore close errors */
      }
      notifyClosed();
    },
  };
}
