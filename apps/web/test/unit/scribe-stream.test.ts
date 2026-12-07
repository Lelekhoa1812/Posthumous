import { afterEach, describe, expect, it, vi } from "vitest";
import {
  SCRIBE_CHUNK_SAMPLES,
  SCRIBE_SAMPLE_RATE,
  buildScribeStreamUrl,
  createScribeStream,
  float32ToInt16Le,
  float32ToPcm16Base64,
  type ScribeSocketLike,
} from "../../src/lib/talk/scribe-stream";

/**
 * Named mock WebSocket for unit tests (Invariant 8). Captures outbound JSON frames and
 * lets tests drive `open`, `message`, `error`, and `close` transitions deterministically.
 */
class MockScribeSocket implements ScribeSocketLike {
  static instances: MockScribeSocket[] = [];

  readonly url: string;
  readyState = 0; // CONNECTING
  sent: string[] = [];
  closedWith: { code?: number; reason?: string } | null = null;
  onopen: ((event: unknown) => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onclose: ((event: { code?: number; reason?: string }) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    MockScribeSocket.instances.push(this);
  }

  send(data: string): void {
    if (this.readyState !== 1) throw new Error("socket is not open");
    this.sent.push(data);
  }

  close(code?: number, reason?: string): void {
    this.closedWith = { code, reason };
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }

  triggerOpen(): void {
    this.readyState = 1;
    this.onopen?.({});
  }

  triggerMessage(payload: Record<string, unknown> | string): void {
    const data = typeof payload === "string" ? payload : JSON.stringify(payload);
    this.onmessage?.({ data });
  }

  triggerError(): void {
    this.onerror?.({});
  }

  triggerDisconnect(code = 1006, reason = "abnormal_closure"): void {
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }

  parsedSent(): Record<string, unknown>[] {
    return this.sent.map((raw) => JSON.parse(raw) as Record<string, unknown>);
  }
}

afterEach(() => {
  MockScribeSocket.instances = [];
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("scribe-stream: URL and PCM encoding", () => {
  it("builds the Scribe v2 Realtime WebSocket URL with manual commit and pcm_16000", () => {
    expect(buildScribeStreamUrl("tok_abc123", "en")).toBe(
      "wss://api.elevenlabs.io/v1/speech-to-text/realtime?model_id=scribe_v2_realtime&token=tok_abc123&language_code=en&audio_format=pcm_16000&commit_strategy=manual",
    );
    expect(buildScribeStreamUrl("tok_vi+1", "vi")).toBe(
      "wss://api.elevenlabs.io/v1/speech-to-text/realtime?model_id=scribe_v2_realtime&token=tok_vi%2B1&language_code=vi&audio_format=pcm_16000&commit_strategy=manual",
    );
    expect(buildScribeStreamUrl("tok_auto", "auto")).toBe(
      "wss://api.elevenlabs.io/v1/speech-to-text/realtime?model_id=scribe_v2_realtime&token=tok_auto&audio_format=pcm_16000&commit_strategy=manual",
    );
  });

  it("converts 16 kHz Float32 samples into clamped Int16 little-endian PCM bytes", () => {
    const samples = new Float32Array([-1.5, -1.0, -0.5, 0, 0.5, 1.0, 2.0, Number.NaN]);
    const bytes = float32ToInt16Le(samples);
    expect(bytes.byteLength).toBe(samples.length * 2);

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(view.getInt16(0, true)).toBe(-32768);
    expect(view.getInt16(2, true)).toBe(-32768);
    expect(view.getInt16(4, true)).toBe(-16384);
    expect(view.getInt16(6, true)).toBe(0);
    expect(view.getInt16(8, true)).toBe(16384);
    expect(view.getInt16(10, true)).toBe(32767);
    expect(view.getInt16(12, true)).toBe(32767);
    expect(view.getInt16(14, true)).toBe(0);

    const decoded = Buffer.from(float32ToPcm16Base64(samples), "base64");
    expect(Array.from(decoded)).toEqual(Array.from(bytes));
  });
});

describe("scribe-stream: 100 ms framing, partials and manual commit", () => {
  it("accumulates 512-sample VAD frames into 100 ms (1,600-sample) Int16 base64 chunks and flushes tail on commit", async () => {
    const stream = createScribeStream({
      token: "tok_single_use_1234567890",
      locale: "en",
      WebSocketImpl: MockScribeSocket,
    });
    const ws = MockScribeSocket.instances[0]!;
    expect(ws.url).toBe(buildScribeStreamUrl("tok_single_use_1234567890", "en"));
    ws.triggerOpen();

    // Push 4 x 512 = 2,048 samples -> emits one 1,600-sample chunk, leaves 448 buffered.
    for (let i = 0; i < 4; i += 1) {
      const frame = new Float32Array(512).fill(0.25);
      stream.pushAudio(frame);
    }

    expect(ws.sent).toHaveLength(1);
    const first = ws.parsedSent()[0]!;
    expect(first).toMatchObject({
      message_type: "input_audio_chunk",
      commit: false,
      sample_rate: SCRIBE_SAMPLE_RATE,
    });
    const firstBytes = Buffer.from(first.audio_base_64 as string, "base64");
    expect(firstBytes.byteLength).toBe(SCRIBE_CHUNK_SAMPLES * 2);

    // Commit flushes the remaining 448 samples first, then sends the empty manual commit chunk.
    const commitPromise = stream.commit();
    expect(ws.sent).toHaveLength(3);
    const tail = ws.parsedSent()[1]!;
    expect(tail).toMatchObject({
      message_type: "input_audio_chunk",
      commit: false,
      sample_rate: SCRIBE_SAMPLE_RATE,
    });
    expect(Buffer.from(tail.audio_base_64 as string, "base64").byteLength).toBe(448 * 2);

    const commitMsg = ws.parsedSent()[2]!;
    expect(commitMsg).toMatchObject({
      message_type: "input_audio_chunk",
      audio_base_64: "",
      commit: true,
    });

    ws.triggerMessage({ message_type: "committed_transcript", text: "  Tell me about the river market.  " });
    await expect(commitPromise).resolves.toBe("Tell me about the river market.");
    stream.close();
  });

  it("queues chunks pushed while connecting and flushes them once the socket opens", async () => {
    const stream = createScribeStream({
      token: "tok_single_use_1234567890",
      locale: "vi",
      WebSocketImpl: MockScribeSocket,
    });
    const ws = MockScribeSocket.instances[0]!;

    stream.pushAudio(new Float32Array(SCRIBE_CHUNK_SAMPLES).fill(0.1));
    expect(ws.sent).toHaveLength(0);

    ws.triggerOpen();
    expect(ws.sent).toHaveLength(1);

    const commitPromise = stream.commit();
    ws.triggerMessage({ message_type: "committed_transcript", text: "Chợ bên sông mở lúc mấy giờ?" });
    await expect(commitPromise).resolves.toBe("Chợ bên sông mở lúc mấy giờ?");
    stream.close();
  });

  it("streams live partial_transcript messages to listeners and supports unsubscribing", () => {
    const stream = createScribeStream({
      token: "tok_single_use_1234567890",
      locale: "en",
      WebSocketImpl: MockScribeSocket,
    });
    const ws = MockScribeSocket.instances[0]!;
    ws.triggerOpen();

    const partials: string[] = [];
    const unsubscribe = stream.onPartial((text) => partials.push(text));

    ws.triggerMessage({ message_type: "session_started", session_id: "sess_1" });
    ws.triggerMessage({ message_type: "partial_transcript", text: "Tell me" });
    ws.triggerMessage({ message_type: "partial_transcript", text: "Tell me about" });
    unsubscribe();
    ws.triggerMessage({ message_type: "partial_transcript", text: "Tell me about Sunday" });

    expect(partials).toEqual(["Tell me", "Tell me about"]);
    stream.close();
  });
});

describe("scribe-stream: graceful fallback on timeout, disconnect and errors", () => {
  it("resolves null on commit timeout so the caller falls back to batch WAV", async () => {
    vi.useFakeTimers();
    const stream = createScribeStream({
      token: "tok_single_use_1234567890",
      locale: "en",
      commitTimeoutMs: 500,
      WebSocketImpl: MockScribeSocket,
    });
    const ws = MockScribeSocket.instances[0]!;
    ws.triggerOpen();

    stream.pushAudio(new Float32Array(SCRIBE_CHUNK_SAMPLES));
    const commitPromise = stream.commit();
    vi.advanceTimersByTime(500);

    await expect(commitPromise).resolves.toBeNull();
    stream.close();
  });

  it("resolves null immediately if the WebSocket disconnects mid-commit (code 1006)", async () => {
    const onClose = vi.fn();
    const stream = createScribeStream({
      token: "tok_single_use_1234567890",
      locale: "en",
      onClose,
      WebSocketImpl: MockScribeSocket,
    });
    const ws = MockScribeSocket.instances[0]!;
    ws.triggerOpen();

    stream.pushAudio(new Float32Array(SCRIBE_CHUNK_SAMPLES));
    const commitPromise = stream.commit();
    ws.triggerDisconnect(1006, "network_drop");

    await expect(commitPromise).resolves.toBeNull();
    expect(stream.isUsable()).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("resolves null if the server sends an error frame or if no audio was pushed", async () => {
    const stream = createScribeStream({
      token: "tok_single_use_1234567890",
      locale: "en",
      WebSocketImpl: MockScribeSocket,
    });
    const ws = MockScribeSocket.instances[0]!;
    ws.triggerOpen();

    // No audio pushed yet -> commit returns null cleanly.
    await expect(stream.commit()).resolves.toBeNull();

    stream.pushAudio(new Float32Array(SCRIBE_CHUNK_SAMPLES));
    const commitPromise = stream.commit();
    ws.triggerMessage({ message_type: "auth_error", error: "expired" });

    await expect(commitPromise).resolves.toBeNull();
    expect(stream.isUsable()).toBe(false);
  });

  it("treats insufficient_audio_activity as a benign empty commit without closing or failing the WebSocket", async () => {
    const onClose = vi.fn();
    const stream = createScribeStream({
      token: "tok_single_use_1234567890",
      locale: "auto",
      onClose,
      WebSocketImpl: MockScribeSocket,
    });
    const ws = MockScribeSocket.instances[0]!;
    expect(ws.url).not.toContain("language_code=");
    ws.triggerOpen();

    stream.pushAudio(new Float32Array(SCRIBE_CHUNK_SAMPLES));
    const commitPromise = stream.commit();
    ws.triggerMessage({ message_type: "insufficient_audio_activity" });

    await expect(commitPromise).resolves.toBe("");
    expect(stream.isUsable()).toBe(true);
    expect(ws.closedWith).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    stream.close();
  });

  it("never logs audio or transcript text to console (Invariant 7)", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const stream = createScribeStream({
      token: "tok_single_use_1234567890",
      locale: "en",
      WebSocketImpl: MockScribeSocket,
    });
    const ws = MockScribeSocket.instances[0]!;
    ws.triggerOpen();
    stream.pushAudio(new Float32Array(SCRIBE_CHUNK_SAMPLES).fill(0.5));
    ws.triggerMessage("{invalid-json");
    ws.triggerMessage({ message_type: "partial_transcript", text: "Private family story" });
    const commitPromise = stream.commit();
    ws.triggerMessage({ message_type: "committed_transcript", text: "Private family story" });
    await commitPromise;
    ws.triggerError();
    stream.close();

    expect(logSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it("rejects injected WebSocket constructors in production (Invariant 8)", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(() =>
      createScribeStream({
        token: "tok_single_use_1234567890",
        locale: "en",
        WebSocketImpl: MockScribeSocket,
      }),
    ).toThrow(/rejected/i);
  });
});
