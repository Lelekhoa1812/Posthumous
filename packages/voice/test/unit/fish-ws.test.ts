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
  splitSpeechChunks,
  synthesiseSpokenPcmLive,
  type FetchLike,
  type FishWebSocketCtor,
  type FishWebSocketEvent,
  type FishWebSocketLike,
  type VoiceRef,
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

    // Exact wire sequence: start -> text(0 + trailing space) -> flush -> text(1) -> stop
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
      { event: "text", text: "First verified sentence. " },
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

function pcmResponse(bytes: Uint8Array): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { "content-type": "audio/pcm", "x-request-id": "req-http-fallback" },
  });
}

describe("synthesiseSpokenPcmLive (WS-first with pre-first-byte HTTP fallback)", () => {
  it("streams multiple breath-group chunks over ONE WebSocket session with flush boundaries and never calls HTTP", async () => {
    const env = { ...TEST_ENV, FISH_AUDIO_MEMORIAL_KEY_INDEXES: "1,2" };
    const key = loadSpeechKeys("fish_audio", env)[0]!;
    const ref: VoiceRef = { provider: "fish_audio", keyFp: key.fp, voiceId: "voice-live-1" };
    const state = new MemoryKeyStateStore();
    const usage = mockUsageSink();

    let httpCalls = 0;
    const mockFetch: FetchLike = async () => {
      httpCalls += 1;
      return pcmResponse(new Uint8Array([99, 99]));
    };

    const pcm0 = new Uint8Array([1, 2, 3, 4]);
    const pcm1 = new Uint8Array([5, 6, 7, 8]);
    let flushCount = 0;

    MockFishWebSocket.onCreate = (sock) => {
      sock.onSend = (raw) => {
        const msg = JSON.parse(raw) as { event: string };
        if (msg.event === "flush") {
          flushCount += 1;
          sock.emitMessage(pcm0);
        } else if (msg.event === "stop") {
          sock.emitMessage(pcm1);
          sock.emitMessage(JSON.stringify({ event: "finish" }));
        }
      };
      queueMicrotask(() => sock.emitOpen());
    };

    const chunks = splitSpeechChunks(
      "First breath group along the river, second breath group near the old wooden bridge, and the final third breath group before sunset.",
      55,
    );
    expect(chunks.length).toBe(3);

    const res = await synthesiseSpokenPcmLive({
      deps: { state, usage, env: { ...env, FISH_AUDIO_LIVE_WS: "1" }, fetchImpl: mockFetch, webSocketImpl: MockWsCtor },
      ref,
      chunks,
      normalize: false,
      normalizeLoudness: false,
    });

    expect(res.transport).toBe("ws");
    expect(res.sampleRate).toBe(FISH_PCM_DEFAULT_SAMPLE_RATE);

    const out: number[] = [];
    for await (const frame of res.stream) out.push(...frame);
    expect(out).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(httpCalls).toBe(0);
    expect(MockFishWebSocket.instances).toHaveLength(1);
    expect(flushCount).toBe(1);

    // Mid-sentence comma chunks do NOT flush after chunk 1 (avoids choppy prosody); trailing spaces separate text frames.
    const sock = MockFishWebSocket.instances[0]!;
    expect(sock.sentEvents.map((e) => e.event)).toEqual([
      "start",
      "text",
      "flush",
      "text",
      "text",
      "stop",
    ]);
    expect(sock.sentEvents.filter((e) => e.event === "text").map((e) => e.text)).toEqual(
      chunks.map((c, idx) => (idx < chunks.length - 1 ? `${c.text} ` : c.text)),
    );
    expect((sock.sentEvents[0] as { request: { normalize: boolean; prosody: { normalize_loudness: boolean } } }).request).toMatchObject({
      normalize: false,
      prosody: { normalize_loudness: false },
    });
    expect(usage.events).toEqual([expect.objectContaining({ status: "OK" })]);
  });

  it("flushes after intermediate sentence-ending chunks while avoiding mid-sentence flushes", async () => {
    const key = loadSpeechKeys("fish_audio", TEST_ENV)[0]!;
    MockFishWebSocket.onCreate = (sock) => {
      sock.onSend = (raw) => {
        const msg = JSON.parse(raw) as { event: string };
        if (msg.event === "flush") sock.emitMessage(new Uint8Array([1, 2]));
        else if (msg.event === "stop") sock.emitMessage(JSON.stringify({ event: "finish" }));
      };
      queueMicrotask(() => sock.emitOpen());
    };
    const res = await fishTtsLiveWs({
      key,
      voiceId: "voice-sent-flush",
      chunks: ["First sentence.", "Second sentence.", "Third sentence."],
      WebSocketImpl: MockWsCtor,
    });
    for await (const _ of res.stream) {
      /* drain */
    }
    const sock = MockFishWebSocket.instances[0]!;
    expect(sock.sentEvents.map((e) => e.event)).toEqual([
      "start",
      "text",
      "flush",
      "text",
      "flush",
      "text",
      "stop",
    ]);
    expect(sock.sentEvents.filter((e) => e.event === "text").map((e) => e.text)).toEqual([
      "First sentence. ",
      "Second sentence. ",
      "Third sentence.",
    ]);
  });

  it("falls back transparently to HTTP fishTtsPcmStream when WS fails BEFORE the first PCM byte", async () => {
    const env = { ...TEST_ENV, FISH_AUDIO_MEMORIAL_KEY_INDEXES: "1,2" };
    const key = loadSpeechKeys("fish_audio", env)[0]!;
    const ref: VoiceRef = { provider: "fish_audio", keyFp: key.fp, voiceId: "voice-fallback-1" };
    const state = new MemoryKeyStateStore();
    const usage = mockUsageSink();

    // WS rejects before emitting any PCM byte (e.g. 502 handshake failure).
    MockFishWebSocket.onCreate = (sock) => {
      queueMicrotask(() => sock.emitError({ status: 502, message: "Unexpected server response: 502" }));
    };

    const httpTexts: string[] = [];
    const pcmA = new Uint8Array([10, 20, 30, 40]);
    const pcmB = new Uint8Array([50, 60, 70, 80]);
    const mockFetch: FetchLike = async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { text: string; format: string };
      expect(body.format).toBe("pcm");
      httpTexts.push(body.text);
      return pcmResponse(httpTexts.length === 1 ? pcmA : pcmB);
    };

    const chunks = splitSpeechChunks("First clause here, and the second clause follows right behind it.", 50);
    expect(chunks.length).toBe(2);

    const res = await synthesiseSpokenPcmLive({
      deps: { state, usage, env: { ...env, FISH_AUDIO_LIVE_WS: "1" }, fetchImpl: mockFetch, webSocketImpl: MockWsCtor },
      ref,
      chunks,
      normalize: false,
      normalizeLoudness: false,
    });

    expect(res.transport).toBe("http");
    expect(MockFishWebSocket.instances).toHaveLength(1);
    // WS pre-first-byte failure did not prematurely cool the key.
    expect(await state.coolUntil("fish_audio", key.fp, "tts")).toBe(0);

    const frames: Uint8Array[] = [];
    for await (const frame of res.stream) frames.push(frame);
    expect(httpTexts).toEqual(chunks.map((c) => c.text));
    // Frame 0 = chunk A, frame 1 = clause gap silence (120 ms at 24 kHz = 5760 bytes), frame 2 = chunk B.
    expect(Array.from(frames[0]!)).toEqual([10, 20, 30, 40]);
    expect(frames[1]!.byteLength).toBe(Math.round((chunks[0]!.gapAfterMs / 1000) * FISH_PCM_DEFAULT_SAMPLE_RATE) * 2);
    expect(frames[1]!.every((b) => b === 0)).toBe(true);
    expect(Array.from(frames[2]!)).toEqual([50, 60, 70, 80]);
    expect(usage.events.every((e) => e.status === "OK")).toBe(true);
  });

  it("gives a silent socket 3 seconds, then speaks over HTTP instead of waiting out the 30-second deadline", async () => {
    const env = { ...TEST_ENV, FISH_AUDIO_MEMORIAL_KEY_INDEXES: "1,2", FISH_AUDIO_LIVE_WS: "1" };
    const key = loadSpeechKeys("fish_audio", env)[0]!;
    const ref: VoiceRef = { provider: "fish_audio", keyFp: key.fp, voiceId: "voice-silent-1" };
    // The socket is created and never says anything, as the live service did on 2026-12-22.
    MockFishWebSocket.onCreate = () => undefined;
    let httpCalls = 0;
    const mockFetch: FetchLike = async () => {
      httpCalls += 1;
      return pcmResponse(new Uint8Array([1, 2, 3, 4]));
    };
    vi.useFakeTimers();
    try {
      const pending = synthesiseSpokenPcmLive({
        deps: { state: new MemoryKeyStateStore(), usage: mockUsageSink(), env, fetchImpl: mockFetch, webSocketImpl: MockWsCtor },
        ref,
        chunks: ["Hello."],
      });
      await vi.advanceTimersByTimeAsync(2_900);
      expect(httpCalls).toBe(0);
      await vi.advanceTimersByTimeAsync(200);
      expect((await pending).transport).toBe("http");
      expect(httpCalls).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does NOT fall back to HTTP after PCM bytes have already been yielded (avoids audio corruption)", async () => {
    const env = { ...TEST_ENV, FISH_AUDIO_MEMORIAL_KEY_INDEXES: "1,2" };
    const key = loadSpeechKeys("fish_audio", env)[0]!;
    const ref: VoiceRef = { provider: "fish_audio", keyFp: key.fp, voiceId: "voice-midstream-err" };
    const state = new MemoryKeyStateStore();
    const usage = mockUsageSink();

    let httpCalls = 0;
    const mockFetch: FetchLike = async () => {
      httpCalls += 1;
      return pcmResponse(new Uint8Array([1, 2, 3, 4]));
    };

    MockFishWebSocket.onCreate = (sock) => {
      sock.onSend = (raw) => {
        if ((JSON.parse(raw) as { event: string }).event === "flush") {
          sock.emitMessage(new Uint8Array([1, 2, 3, 4]));
          queueMicrotask(() => sock.emitClose({ code: 1006 }));
        }
      };
      queueMicrotask(() => sock.emitOpen());
    };

    const res = await synthesiseSpokenPcmLive({
      deps: { state, usage, env: { ...env, FISH_AUDIO_LIVE_WS: "1" }, fetchImpl: mockFetch, webSocketImpl: MockWsCtor },
      ref,
      chunks: ["Opening clause,", "second clause."],
    });
    expect(res.transport).toBe("ws");

    const yielded: Uint8Array[] = [];
    const caught = await (async () => {
      try {
        for await (const frame of res.stream) yielded.push(frame);
        return null;
      } catch (err) {
        return err;
      }
    })();

    expect(yielded).toHaveLength(1);
    expect(caught).toBeInstanceOf(VoiceError);
    expect((caught as VoiceError).code).toBe("tts_truncated");
    // Critically: HTTP fallback was never invoked once PCM bytes had been emitted.
    expect(httpCalls).toBe(0);
    expect(await state.coolUntil("fish_audio", key.fp, "tts")).toBeGreaterThan(Date.now());
    expect(usage.events).toEqual([expect.objectContaining({ status: "ERROR", units: 0 })]);
  });

  it("does not fall back on auth errors or production mock rejection, and stays on HTTP unless FISH_AUDIO_LIVE_WS=1", async () => {
    const env = { ...TEST_ENV, FISH_AUDIO_MEMORIAL_KEY_INDEXES: "1,2" };
    const key = loadSpeechKeys("fish_audio", env)[0]!;
    const ref: VoiceRef = { provider: "fish_audio", keyFp: key.fp, voiceId: "voice-guard" };
    const state = new MemoryKeyStateStore();
    const usage = mockUsageSink();

    let httpCalls = 0;
    const mockFetch: FetchLike = async () => {
      httpCalls += 1;
      return pcmResponse(new Uint8Array([7, 8, 9, 10]));
    };

    // 401 auth failure cools the key and does not fall back to HTTP.
    MockFishWebSocket.onCreate = (sock) => {
      queueMicrotask(() => sock.emitError({ status: 401, message: "Unexpected server response: 401" }));
    };
    await expect(
      synthesiseSpokenPcmLive({
        deps: { state, usage, env: { ...env, FISH_AUDIO_LIVE_WS: "1" }, fetchImpl: mockFetch, webSocketImpl: MockWsCtor },
        ref,
        chunks: ["Hello."],
      }),
    ).rejects.toMatchObject({ code: "auth" });
    expect(httpCalls).toBe(0);
    expect(await state.coolUntil("fish_audio", key.fp, "all")).toBeGreaterThan(Date.now());

    // Production rejects mock WebSocketImpl without falling back to HTTP (Invariant 8).
    const freshState = new MemoryKeyStateStore();
    vi.stubEnv("NODE_ENV", "production");
    await expect(
      synthesiseSpokenPcmLive({
        deps: { state: freshState, usage: mockUsageSink(), env: { ...env, FISH_AUDIO_LIVE_WS: "1" }, fetchImpl: mockFetch, webSocketImpl: MockWsCtor },
        ref,
        chunks: ["Hello."],
      }),
    ).rejects.toMatchObject({ code: "invalid_request" });
    expect(httpCalls).toBe(0);
    vi.unstubAllEnvs();

    // With no flag the socket is not tried: it never produced audio on the live service (2026-12-22).
    MockFishWebSocket.instances = [];
    const res = await synthesiseSpokenPcmLive({
      deps: {
        state: new MemoryKeyStateStore(),
        usage: mockUsageSink(),
        env,
        fetchImpl: mockFetch,
        webSocketImpl: MockWsCtor,
      },
      ref,
      chunks: ["Hello."],
    });
    expect(res.transport).toBe("http");
    expect(MockFishWebSocket.instances).toHaveLength(0);
    expect(httpCalls).toBe(1);
    for await (const _ of res.stream) {
      /* drain */
    }
  });
});
