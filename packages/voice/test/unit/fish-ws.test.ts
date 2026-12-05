import { afterEach, describe, expect, it, vi } from "vitest";
import {
  FISH_DEFAULT_MEMORIAL_MODEL,
  FISH_PCM_DEFAULT_SAMPLE_RATE,
  FISH_WS_DEFAULT_MIN_CHUNK_LENGTH,
  FISH_WS_LIVE_URL,
  MemoryKeyStateStore,
  VoiceError,
  fishTtsLiveWs,
  loadSpeechKeys,
  type FishWebSocketCtor,
  type FishWebSocketEvent,
  type FishWebSocketLike,
} from "./surface";
import { TEST_ENV, mockUsageSink } from "./helpers";

/**
 * Named mock WebSocket implementation for unit tests (Invariant 8).
 * Never used outside Vitest; production code rejects `WebSocketImpl`.
 */
type Listener = (ev: FishWebSocketEvent) => void;

class MockFishWebSocket implements FishWebSocketLike {
  static instances: MockFishWebSocket[] = [];
  static onCreate: ((socket: MockFishWebSocket) => void) | null = null;

  readyState = 0; // CONNECTING
  binaryType = "blob";
  readonly url: string;
  readonly headers: Record<string, string>;
  readonly sentRaw: string[] = [];
  readonly sentEvents: Record<string, unknown>[] = [];
  closed = false;
  closeCode: number | undefined;
  closeReason: string | undefined;

  private listeners: Record<"open" | "message" | "error" | "close", Set<Listener>> = {
    open: new Set(),
    message: new Set(),
    error: new Set(),
    close: new Set(),
  };

  constructor(url: string, options?: { headers?: Record<string, string> }) {
    this.url = url;
    this.headers = { ...(options?.headers ?? {}) };
    MockFishWebSocket.instances.push(this);
    MockFishWebSocket.onCreate?.(this);
  }

  addEventListener(type: "open" | "message" | "error" | "close", listener: Listener): void {
    this.listeners[type].add(listener);
  }

  removeEventListener(type: "open" | "message" | "error" | "close", listener: Listener): void {
    this.listeners[type].delete(listener);
  }

  send(data: string | ArrayBufferLike | ArrayBufferView): void {
    const text = typeof data === "string" ? data : Buffer.from(data as Uint8Array).toString("utf8");
    this.sentRaw.push(text);
    try {
      this.sentEvents.push(JSON.parse(text) as Record<string, unknown>);
    } catch {
      /* non-JSON test payload */
    }
    this.onSend?.(text);
  }

  onSend?: (raw: string) => void;

  close(code?: number, reason?: string): void {
    this.closed = true;
    this.closeCode = code;
    this.closeReason = reason;
    this.readyState = 3; // CLOSED
  }

  emitOpen(): void {
    this.readyState = 1; // OPEN
    for (const fn of [...this.listeners.open]) fn({});
  }

  emitMessage(data: unknown): void {
    for (const fn of [...this.listeners.message]) fn({ data });
  }

  emitError(ev: FishWebSocketEvent = {}): void {
    for (const fn of [...this.listeners.error]) fn(ev);
  }

  emitClose(ev: FishWebSocketEvent = { code: 1000 }): void {
    this.readyState = 3;
    for (const fn of [...this.listeners.close]) fn(ev);
  }
}

const MockWsCtor: FishWebSocketCtor = MockFishWebSocket;

afterEach(() => {
  MockFishWebSocket.instances = [];
  MockFishWebSocket.onCreate = null;
  vi.unstubAllEnvs();
});

describe("fishTtsLiveWs", () => {
  it("sends start, chunk 0, flush, remaining chunks and stop, yielding binary and base64 PCM frames", async () => {
    const key = loadSpeechKeys("fish_audio", TEST_ENV)[1]!;
    const state = new MemoryKeyStateStore();
    const usage = mockUsageSink();

    const pcmA = new Uint8Array([1, 2, 3, 4, 5, 6]);
    const pcmB = new Uint8Array([7, 8, 9, 10]);

    MockFishWebSocket.onCreate = (sock) => {
      sock.onSend = (raw) => {
        const msg = JSON.parse(raw) as { event: string };
        if (msg.event === "flush") {
          sock.emitMessage(pcmA);
        } else if (msg.event === "stop") {
          sock.emitMessage(JSON.stringify({ event: "audio", audio: Buffer.from(pcmB).toString("base64") }));
          sock.emitMessage(JSON.stringify({ event: "finish", reason: "stop" }));
        }
      };
      queueMicrotask(() => sock.emitOpen());
    };

    const res = await fishTtsLiveWs({
      key,
      voiceId: "voice-ws-1",
      chunks: ["  First verified sentence.  ", "Second verified sentence."],
      pool: { state, usage },
      WebSocketImpl: MockWsCtor,
    });

    expect(res.sampleRate).toBe(FISH_PCM_DEFAULT_SAMPLE_RATE);
    expect(res.ttfbMs).toBeGreaterThanOrEqual(0);
    expect(res.requestId).toBeNull();

    const received: number[] = [];
    for await (const frame of res.stream) {
      received.push(...frame);
    }
    expect(received).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

    expect(MockFishWebSocket.instances).toHaveLength(1);
    const sock = MockFishWebSocket.instances[0]!;
    expect(sock.url).toBe(FISH_WS_LIVE_URL);
    expect(sock.headers).toEqual({
      Authorization: `Bearer ${key.secret}`,
      model: FISH_DEFAULT_MEMORIAL_MODEL,
    });

    // Exact wire sequence: start -> text(0) -> flush -> text(1) -> stop
    expect(sock.sentEvents).toEqual([
      {
        event: "start",
        request: {
          text: "",
          format: "pcm",
          sample_rate: 24_000,
          latency: "balanced",
          chunk_length: 100,
          min_chunk_length: FISH_WS_DEFAULT_MIN_CHUNK_LENGTH,
          normalize: true,
          prosody: { speed: 1, volume: 0, normalize_loudness: true },
          reference_id: "voice-ws-1",
        },
      },
      { event: "text", text: "First verified sentence." },
      { event: "flush" },
      { event: "text", text: "Second verified sentence." },
      { event: "stop" },
    ]);

    expect(usage.events).toEqual([
      expect.objectContaining({
        provider: "fish_audio",
        keyFp: key.fp,
        feature: "tts",
        units: "First verified sentence.".length + "Second verified sentence.".length,
        unitKind: "characters",
        status: "OK",
      }),
    ]);
  });

  it("flushes chunk 0 immediately and resolves first audio before later async chunks arrive", async () => {
    const key = loadSpeechKeys("fish_audio", TEST_ENV)[0]!;
    let releaseSecondChunk!: () => void;
    const secondChunkGate = new Promise<void>((resolve) => {
      releaseSecondChunk = resolve;
    });

    async function* verifiedChunks(): AsyncGenerator<string> {
      yield "Opening line.";
      await secondChunkGate;
      yield "Follow-up line.";
    }

    const pcm0 = new Uint8Array([11, 22, 33, 44]);
    const pcm1 = new Uint8Array([55, 66, 77, 88]);

    MockFishWebSocket.onCreate = (sock) => {
      sock.onSend = (raw) => {
        const msg = JSON.parse(raw) as { event: string };
        if (msg.event === "flush") {
          sock.emitMessage(pcm0.buffer.slice(0));
        } else if (msg.event === "stop") {
          sock.emitMessage(pcm1);
          sock.emitMessage(JSON.stringify({ event: "finish" }));
        }
      };
      queueMicrotask(() => sock.emitOpen());
    };

    const res = await fishTtsLiveWs({
      key,
      voiceId: "voice-async-1",
      model: "s3-pro",
      speed: 2.0, // clamped to 1.3
      chunks: verifiedChunks(),
      WebSocketImpl: MockWsCtor,
    });

    // First audio arrived while chunk 1 is still gated!
    const sock = MockFishWebSocket.instances[0]!;
    expect(sock.sentEvents.map((e) => e.event)).toEqual(["start", "text", "flush"]);
    expect((sock.sentEvents[0] as { request: { latency: string; prosody: { speed: number } } }).request).toMatchObject({
      latency: "low",
      prosody: { speed: 1.3, volume: 0, normalize_loudness: true },
    });

    releaseSecondChunk();
    const out: number[] = [];
    for await (const frame of res.stream) out.push(...frame);
    expect(out).toEqual([11, 22, 33, 44, 55, 66, 77, 88]);
    expect(sock.sentEvents.map((e) => e.event)).toEqual(["start", "text", "flush", "text", "stop"]);
  });

  it("cools the key on 429 without leaking secrets or spoken text", async () => {
    const key = loadSpeechKeys("fish_audio", TEST_ENV)[0]!;
    const state = new MemoryKeyStateStore();
    const usage = mockUsageSink();
    const privateWords = "Secret memorial words that must never appear in errors";

    MockFishWebSocket.onCreate = (sock) => {
      queueMicrotask(() => sock.emitError({ status: 429, retryAfterS: 35, message: "Unexpected server response: 429" }));
    };

    const err = await fishTtsLiveWs({
      key,
      voiceId: "voice-429",
      chunks: [privateWords],
      pool: { state, usage },
      WebSocketImpl: MockWsCtor,
    }).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(VoiceError);
    expect((err as VoiceError).code).toBe("rate_limited");
    expect((err as VoiceError).retryAfterS).toBe(35);
    expect((err as VoiceError).message).not.toContain(key.secret);
    expect((err as VoiceError).message).not.toContain(privateWords);
    expect(await state.coolUntil("fish_audio", key.fp, "tts")).toBeGreaterThan(Date.now());
    expect(usage.events).toEqual([expect.objectContaining({ status: "RATE_LIMITED", units: 0 })]);

    // Subsequent call immediately fails with exhausted without opening a new socket.
    await expect(
      fishTtsLiveWs({
        key,
        voiceId: "voice-429",
        chunks: ["Another line."],
        pool: { state, usage },
        WebSocketImpl: MockWsCtor,
      }),
    ).rejects.toMatchObject({ code: "exhausted" });
    expect(MockFishWebSocket.instances).toHaveLength(1);
  });

  it("cools the all-scope key on 401 and 403 auth failures without leaking secrets or text", async () => {
    for (const status of [401, 403] as const) {
      const key = loadSpeechKeys("fish_audio", TEST_ENV)[0]!;
      const state = new MemoryKeyStateStore();
      const usage = mockUsageSink();
      const spoken = "Private family story";

      MockFishWebSocket.onCreate = (sock) => {
        queueMicrotask(() => sock.emitError({ message: `Unexpected server response: ${status}` }));
      };

      const err = await fishTtsLiveWs({
        key,
        voiceId: "voice-auth",
        chunks: [spoken],
        pool: { state, usage },
        WebSocketImpl: MockWsCtor,
      }).catch((e: unknown) => e);

      expect(err).toBeInstanceOf(VoiceError);
      expect((err as VoiceError).code).toBe("auth");
      expect((err as VoiceError).message).not.toContain(key.secret);
      expect((err as VoiceError).message).not.toContain(spoken);
      expect(await state.coolUntil("fish_audio", key.fp, "all")).toBeGreaterThan(Date.now());
      expect(await state.coolUntil("fish_audio", key.fp, "tts")).toBeGreaterThan(Date.now());
      expect(usage.events[0]?.status).toBe("AUTH");
    }
  });

  it("aborts cleanly via AbortSignal before and during streaming without cooling the key", async () => {
    const key = loadSpeechKeys("fish_audio", TEST_ENV)[0]!;
    const state = new MemoryKeyStateStore();
    const usage = mockUsageSink();

    // Case 1: Abort while waiting for first audio byte
    const ctl1 = new AbortController();
    MockFishWebSocket.onCreate = (sock) => {
      queueMicrotask(() => {
        sock.emitOpen();
        ctl1.abort();
      });
    };

    await expect(
      fishTtsLiveWs({
        key,
        voiceId: "voice-abort-1",
        chunks: ["Hello."],
        pool: { state, usage },
        signal: ctl1.signal,
        WebSocketImpl: MockWsCtor,
      }),
    ).rejects.toMatchObject({ code: "timeout", retryable: false });

    expect(MockFishWebSocket.instances[0]?.closed).toBe(true);
    expect(await state.coolUntil("fish_audio", key.fp, "tts")).toBe(0);
    expect(usage.events).toHaveLength(0);

    // Case 2: Abort mid-stream after first frame
    const ctl2 = new AbortController();
    MockFishWebSocket.onCreate = (sock) => {
      sock.onSend = (raw) => {
        const msg = JSON.parse(raw) as { event: string };
        if (msg.event === "flush") {
          sock.emitMessage(new Uint8Array([1, 2, 3, 4]));
        }
      };
      queueMicrotask(() => sock.emitOpen());
    };

    const res = await fishTtsLiveWs({
      key,
      voiceId: "voice-abort-2",
      chunks: ["Still speaking."],
      pool: { state, usage },
      signal: ctl2.signal,
      WebSocketImpl: MockWsCtor,
    });

    const received: Uint8Array[] = [];
    for await (const frame of res.stream) {
      received.push(frame);
      ctl2.abort();
    }
    expect(received).toHaveLength(1);
    expect(MockFishWebSocket.instances[1]?.closed).toBe(true);
    expect(await state.coolUntil("fish_audio", key.fp, "tts")).toBe(0);
    // Pool inflight slot was released so a new acquire succeeds even with maxInflight = 1.
    expect(await state.acquire("fish_audio", key.fp, 1)).toBe(true);
  });

  it("rejects injected WebSocketImpl in production or outside Vitest (Invariant 8)", async () => {
    const key = loadSpeechKeys("fish_audio", TEST_ENV)[0]!;

    vi.stubEnv("NODE_ENV", "production");
    await expect(
      fishTtsLiveWs({
        key,
        voiceId: "voice-prod",
        chunks: ["Hello."],
        WebSocketImpl: MockWsCtor,
      }),
    ).rejects.toMatchObject({ code: "invalid_request" });

    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("VITEST", "");
    await expect(
      fishTtsLiveWs({
        key,
        voiceId: "voice-no-vitest",
        chunks: ["Hello."],
        WebSocketImpl: MockWsCtor,
      }),
    ).rejects.toMatchObject({ code: "invalid_request" });
  });

  it("validates empty chunks, sample rate and double stream consumption", async () => {
    const key = loadSpeechKeys("fish_audio", TEST_ENV)[0]!;

    await expect(
      fishTtsLiveWs({ key, voiceId: "v1", chunks: ["   ", ""], WebSocketImpl: MockWsCtor }),
    ).rejects.toMatchObject({ code: "invalid_request" });

    await expect(
      fishTtsLiveWs({ key, voiceId: "v1", chunks: ["Hi."], sampleRate: 1_000, WebSocketImpl: MockWsCtor }),
    ).rejects.toMatchObject({ code: "invalid_request" });

    MockFishWebSocket.onCreate = (sock) => {
      sock.onSend = (raw) => {
        if ((JSON.parse(raw) as { event: string }).event === "flush") {
          sock.emitMessage(new Uint8Array([9, 8, 7, 6]));
          sock.emitMessage(JSON.stringify({ event: "finish" }));
        }
      };
      queueMicrotask(() => sock.emitOpen());
    };
    const res = await fishTtsLiveWs({ key, voiceId: "v1", chunks: ["Hi."], WebSocketImpl: MockWsCtor });
    for await (const _ of res.stream) {
      /* drain */
    }
    await expect(async () => {
      for await (const _ of res.stream) {
        /* second consumption must fail */
      }
    }).rejects.toMatchObject({ code: "invalid_request" });
  });
});
