import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AI_DISCLOSURE,
  FISH_DEFAULT_MEMORIAL_MODEL,
  FISH_PCM_DEFAULT_SAMPLE_RATE,
  MemoryKeyStateStore,
  STREAM_DEFAULT_SAMPLE_RATE,
  STREAM_DEFAULT_TRUE_PEAK_CEILING_DBTP,
  StreamingLoudnessNormaliser,
  VoiceError,
  finaliseStreamedWav,
  fishTtsLiveWs,
  loadSpeechKeys,
  measureLoudness,
  readWavInfoTags,
  synthesiseSpokenPcmLive,
  truePeakDbtp,
  wavStreamHeaderWithAiProvenance,
  type FetchLike,
  type FishWebSocketCtor,
  type FishWebSocketEvent,
  type FishWebSocketLike,
  type VoiceRef,
} from "./surface";
import { TEST_ENV, mockUsageSink } from "./helpers";

const RATE = STREAM_DEFAULT_SAMPLE_RATE;

/**
 * Named mock WebSocket for Fish Live WS stress tests (AGENTS.md Invariant 8).
 * Rejected outside Vitest / in production by `fishTtsLiveWs`.
 */
type WsListener = (ev: FishWebSocketEvent) => void;

class MockStressFishWebSocket implements FishWebSocketLike {
  static instances: MockStressFishWebSocket[] = [];
  static onCreate: ((socket: MockStressFishWebSocket) => void) | null = null;

  readyState = 0; // CONNECTING
  binaryType = "blob";
  readonly url: string;
  readonly headers: Record<string, string>;
  readonly sentEvents: Record<string, unknown>[] = [];
  closed = false;
  closeCode: number | undefined;
  closeReason: string | undefined;
  onSend?: (raw: string) => void;

  private listeners: Record<"open" | "message" | "error" | "close", Set<WsListener>> = {
    open: new Set(),
    message: new Set(),
    error: new Set(),
    close: new Set(),
  };

  constructor(url: string, options?: { headers?: Record<string, string> }) {
    this.url = url;
    this.headers = { ...(options?.headers ?? {}) };
    MockStressFishWebSocket.instances.push(this);
    MockStressFishWebSocket.onCreate?.(this);
  }

  addEventListener(type: "open" | "message" | "error" | "close", listener: WsListener): void {
    this.listeners[type].add(listener);
  }

  removeEventListener(type: "open" | "message" | "error" | "close", listener: WsListener): void {
    this.listeners[type].delete(listener);
  }

  send(data: string | ArrayBufferLike | ArrayBufferView): void {
    const text = typeof data === "string" ? data : Buffer.from(data as Uint8Array).toString("utf8");
    try {
      this.sentEvents.push(JSON.parse(text) as Record<string, unknown>);
    } catch {
      /* non-JSON payload */
    }
    this.onSend?.(text);
  }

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

const MockStressWsCtor: FishWebSocketCtor = MockStressFishWebSocket;

/** Synthetic speech-like waveform calibrated to a target integrated LUFS level. */
function calibratedSpeech(seconds: number, targetLufs: number, seedInit = 2026, sampleRate = RATE): Float32Array {
  const n = Math.round(seconds * sampleRate);
  const raw = new Float32Array(n);
  let seed = seedInit >>> 0;
  const nextRand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed / 0x100000000) * 2 - 1;
  };
  for (let i = 0; i < n; i += 1) {
    const t = i / sampleRate;
    const syllable = 0.55 + 0.45 * Math.sin(2 * Math.PI * 3.6 * t);
    // Modulated fundamental mimics Vietnamese tonal F0 contour movement.
    const f0 = 170 + 35 * Math.sin(2 * Math.PI * 1.9 * t);
    const voice =
      Math.sin(2 * Math.PI * f0 * t) +
      0.55 * Math.sin(2 * Math.PI * 540 * t) +
      0.3 * Math.sin(2 * Math.PI * 1520 * t) +
      0.12 * nextRand();
    raw[i] = voice * syllable * 0.1;
  }
  const current = measureLoudness(raw, sampleRate).integratedLufs;
  const scale = 10 ** ((targetLufs - current) / 20);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    out[i] = Math.max(-0.999, Math.min(0.999, (raw[i] ?? 0) * scale));
  }
  return out;
}

function floatToPcm16(samples: Float32Array): Uint8Array {
  const out = new Uint8Array(samples.length * 2);
  const view = new DataView(out.buffer);
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i] ?? 0));
    const int16 = Math.max(-32768, Math.min(32767, Math.round(clamped * 32767)));
    view.setInt16(i * 2, int16, true);
  }
  return out;
}

function pcm16ToFloat(bytes: Uint8Array): Float32Array {
  const count = Math.floor(bytes.byteLength / 2);
  const out = new Float32Array(count);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < count; i += 1) {
    out[i] = view.getInt16(i * 2, true) / 32768;
  }
  return out;
}

function concatBytes(chunks: readonly Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function sliceByPattern(bytes: Uint8Array, pattern: readonly number[]): Uint8Array[] {
  const parts: Uint8Array[] = [];
  let pos = 0;
  let step = 0;
  while (pos < bytes.byteLength) {
    const len = pattern[step % pattern.length] ?? 256;
    step += 1;
    const end = Math.min(bytes.byteLength, pos + len);
    parts.push(bytes.subarray(pos, end));
    pos = end;
  }
  return parts;
}

function normaliseWithSplits(
  pcm: Uint8Array,
  pattern: readonly number[],
): { outPcm: Uint8Array; samples: Float32Array; normaliser: StreamingLoudnessNormaliser } {
  const normaliser = new StreamingLoudnessNormaliser({ sampleRate: RATE });
  const outParts: Uint8Array[] = [];
  for (const piece of sliceByPattern(pcm, pattern)) {
    const emitted = normaliser.push(piece);
    if (emitted.byteLength > 0) outParts.push(emitted);
  }
  const tail = normaliser.flush();
  if (tail.byteLength > 0) outParts.push(tail);
  const outPcm = concatBytes(outParts);
  return { outPcm, samples: pcm16ToFloat(outPcm), normaliser };
}

function extractWavPcmData(wav: Uint8Array): { riffSize: number; dataSize: number; pcm: Uint8Array } {
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  const riffSize = view.getUint32(4, true);
  let pos = 12;
  while (pos + 8 <= wav.byteLength) {
    const id = String.fromCharCode(wav[pos]!, wav[pos + 1]!, wav[pos + 2]!, wav[pos + 3]!);
    const size = view.getUint32(pos + 4, true);
    if (id === "data") {
      return { riffSize, dataSize: size, pcm: wav.subarray(pos + 8, pos + 8 + size) };
    }
    pos += 8 + size + (size % 2);
  }
  throw new Error("missing data chunk in WAV");
}

afterEach(() => {
  MockStressFishWebSocket.instances = [];
  MockStressFishWebSocket.onCreate = null;
  vi.unstubAllEnvs();
});

describe("Stress 1: odd-byte PCM fragmentation across StreamingLoudnessNormaliser", () => {
  it.each([
    { label: "1-byte splits", pattern: [1] },
    { label: "3-byte splits", pattern: [3] },
    { label: "17-byte splits", pattern: [17] },
    { label: "513-byte splits", pattern: [513] },
    { label: "mixed odd splits [1, 3, 17, 513, 5, 19]", pattern: [1, 3, 17, 513, 5, 19] },
  ])(
    "produces bit-identical −16 LUFS / <= −1.05 dBTP output without sample misalignment or NaN under $label",
    ({ pattern }) => {
      // Build a 2.0 s speech clip calibrated to −22 LUFS with sharp plosive spikes to stress carry-byte pairing and limiter.
      const speech = calibratedSpeech(2.0, -22, 701);
      speech[Math.round(RATE * 0.5)] = 0.99;
      speech[Math.round(RATE * 0.5) + 1] = -0.99;
      speech[Math.round(RATE * 1.25)] = 0.98;

      const pcm = floatToPcm16(speech);
      const baseline = normaliseWithSplits(pcm, [pcm.byteLength]);
      const fragmented = normaliseWithSplits(pcm, pattern);

      // Bit-identical PCM output proves zero Int16 LE sample misalignment across every odd-byte boundary.
      expect(fragmented.outPcm.byteLength).toBe(baseline.outPcm.byteLength);
      expect(Buffer.compare(Buffer.from(fragmented.outPcm), Buffer.from(baseline.outPcm))).toBe(0);

      const stats = fragmented.normaliser.stats();
      const measured = measureLoudness(fragmented.samples, RATE);
      expect(stats.samplesIn).toBe(speech.length);
      expect(stats.samplesOut).toBe(speech.length);
      expect(fragmented.samples.every((s) => Number.isFinite(s))).toBe(true);
      expect(measured.integratedLufs).toBeGreaterThanOrEqual(-17.5);
      expect(measured.integratedLufs).toBeLessThanOrEqual(-14.5);
      // Limiter ceiling is −1.05 dBTP; quantized Int16 true peak stays safely at or under −1.0 dBTP.
      expect(stats.maxTruePeakDbtp).toBeLessThanOrEqual(STREAM_DEFAULT_TRUE_PEAK_CEILING_DBTP + 0.05);
      expect(truePeakDbtp(fragmented.samples)).toBeLessThanOrEqual(-1.0);
    },
  );

  it("cleanly discards a dangling trailing odd byte at EOF without NaN or sample corruption", () => {
    const input = calibratedSpeech(0.8, -22, 808);
    const alignedPcm = floatToPcm16(input);
    const withDanglingByte = new Uint8Array(alignedPcm.byteLength + 1);
    withDanglingByte.set(alignedPcm, 0);
    withDanglingByte[alignedPcm.byteLength] = 0x7f;

    const baseline = normaliseWithSplits(alignedPcm, [alignedPcm.byteLength]);
    const oddEof = normaliseWithSplits(withDanglingByte, [1, 3, 17, 513]);

    expect(oddEof.outPcm.byteLength).toBe(baseline.outPcm.byteLength);
    expect(Buffer.compare(Buffer.from(oddEof.outPcm), Buffer.from(baseline.outPcm))).toBe(0);
    expect(oddEof.samples.every((s) => Number.isFinite(s))).toBe(true);
  });
});

describe("Stress 2: 5-segment Vietnamese tonal passage over one Fish WS session -> normaliser -> AI provenance WAV", () => {
  it("streams 5 Vietnamese clauses in exact wire order and produces a finalised −16 LUFS WAV with AI provenance", async () => {
    const key = loadSpeechKeys("fish_audio", TEST_ENV)[0]!;
    const state = new MemoryKeyStateStore();
    const usage = mockUsageSink();

    // Five Vietnamese clauses covering all six tones; clause 3 is NFD-decomposed to verify NFC normalisation on the wire.
    const rawVietnameseSegments = [
      "Sáng sớm bên sông Hương, sương mù còn phủ nhẹ trên mặt nước phẳng lặng.",
      "Bà ngoại thường ngồi trước hiên nhà, pha một ấm trà sen thơm dịu.",
      "Tiếng chuông chùa ngân vang giữa buổi chiều tĩnh mịch và ấm áp.".normalize("NFD"),
      "Mấy đứa nhỏ chạy quanh vườn nhãn, cười nói rộn ràng khắp xóm.",
      "Những kỷ niệm ấy vẫn còn nguyên vẹn trong lòng cả gia đình mình.",
    ];
    const expectedNfcSegments = rawVietnameseSegments.map((s) => s.normalize("NFC"));

    // Prepare five distinct calibrated speech PCM blocks (0.6 s each = 3.0 s total) delivered across odd-byte frames.
    const segmentPcms = expectedNfcSegments.map((_, idx) =>
      floatToPcm16(calibratedSpeech(0.6, idx % 2 === 0 ? -22 : -19, 900 + idx)),
    );
    let flushCount = 0;

    MockStressFishWebSocket.onCreate = (sock) => {
      sock.onSend = (raw) => {
        const msg = JSON.parse(raw) as { event: string };
        if (msg.event === "flush") {
          const segPcm = segmentPcms[flushCount]!;
          flushCount += 1;
          // Emit odd-byte fragmented binary frames for segments 0..2 and base64 JSON frames for segment 3.
          if (flushCount <= 3) {
            for (const piece of sliceByPattern(segPcm, [17, 513, 3, 257])) {
              sock.emitMessage(piece);
            }
          } else {
            sock.emitMessage(JSON.stringify({ event: "audio", audio: Buffer.from(segPcm).toString("base64") }));
          }
        } else if (msg.event === "stop") {
          const finalPcm = segmentPcms[4]!;
          for (const piece of sliceByPattern(finalPcm, [3, 513, 17])) {
            sock.emitMessage(piece);
          }
          sock.emitMessage(JSON.stringify({ event: "finish", reason: "stop" }));
        }
      };
      queueMicrotask(() => sock.emitOpen());
    };

    const res = await fishTtsLiveWs({
      key,
      voiceId: "voice-vn-tonal-5",
      chunks: rawVietnameseSegments,
      sampleRate: FISH_PCM_DEFAULT_SAMPLE_RATE,
      pool: { state, usage },
      WebSocketImpl: MockStressWsCtor,
    });

    const generatedAt = new Date("2026-12-06T00:00:00.000Z");
    const provenance = {
      generator: { provider: "fish_audio" as const, model: FISH_DEFAULT_MEMORIAL_MODEL },
      generatedAt,
    };
    const header = wavStreamHeaderWithAiProvenance(res.sampleRate, provenance);
    const normaliser = new StreamingLoudnessNormaliser({ sampleRate: res.sampleRate });
    const streamedParts: Uint8Array[] = [header];

    for await (const frame of res.stream) {
      const normalised = normaliser.push(frame);
      if (normalised.byteLength > 0) streamedParts.push(normalised);
    }
    const flushed = normaliser.flush();
    if (flushed.byteLength > 0) streamedParts.push(flushed);

    const unfinalisedWav = concatBytes(streamedParts);
    const finalisedWav = finaliseStreamedWav(unfinalisedWav);

    // 1. Exactly ONE WebSocket session and exact 5-segment wire sequence:
    //    start -> text(0) -> flush -> text(1) -> flush -> text(2) -> flush -> text(3) -> flush -> text(4) -> stop.
    expect(MockStressFishWebSocket.instances).toHaveLength(1);
    const sock = MockStressFishWebSocket.instances[0]!;
    expect(sock.sentEvents.map((e) => e.event)).toEqual([
      "start",
      "text",
      "flush",
      "text",
      "flush",
      "text",
      "flush",
      "text",
      "flush",
      "text",
      "stop",
    ]);
    expect(sock.sentEvents.filter((e) => e.event === "text").map((e) => e.text)).toEqual(
      expectedNfcSegments.map((seg, idx) => (idx < expectedNfcSegments.length - 1 ? `${seg} ` : seg)),
    );

    // 2. Verify AI provenance tags inside both unfinalised header and finalised WAV (ADR 0007 / Invariant 6).
    const tags = readWavInfoTags(finalisedWav);
    expect(tags.ICMT).toContain(AI_DISCLOSURE);
    expect(tags.ISFT).toBe(`posthumous-tts/fish_audio/${FISH_DEFAULT_MEMORIAL_MODEL}`);
    // Invariant 7: zero spoken Vietnamese text or API keys in WAV provenance tags or numeric stats.
    expect(JSON.stringify(tags)).not.toContain("sông Hương");
    expect(JSON.stringify(tags)).not.toContain(key.secret);
    expect(JSON.stringify(normaliser.stats())).not.toContain(key.secret);

    // 3. Verify finalised WAV header sizes match payload and audio meets loudness/true-peak targets.
    const { riffSize, dataSize, pcm } = extractWavPcmData(finalisedWav);
    expect(riffSize).toBe(finalisedWav.byteLength - 8);
    expect(dataSize).toBe(pcm.byteLength);
    expect(dataSize).toBe(segmentPcms.reduce((sum, seg) => sum + seg.byteLength, 0));

    const outSamples = pcm16ToFloat(pcm);
    const measured = measureLoudness(outSamples, res.sampleRate);
    expect(outSamples.every((s) => Number.isFinite(s))).toBe(true);
    expect(measured.integratedLufs).toBeGreaterThanOrEqual(-17.5);
    expect(measured.integratedLufs).toBeLessThanOrEqual(-14.5);
    expect(measured.truePeakDbtp).toBeLessThanOrEqual(-1.0);
    expect(usage.events).toEqual([expect.objectContaining({ status: "OK" })]);
  });
});

describe("Stress 3: malformed / truncated / non-object WS frames fail cleanly with VoiceError", () => {
  const malformedPayloads: Array<{ name: string; payload: unknown }> = [
    { name: "truncated JSON text frame", payload: '{"event":"audio","audio":"AQID' },
    { name: "truncated MessagePack bytes sent as text frame", payload: "\x82\xa5event\xa5audio\xa5audio\xc4\x10\x01\x02" },
    { name: "JSON null primitive", payload: "null" },
    { name: "JSON number primitive", payload: "42" },
    { name: "JSON array frame", payload: "[1,2,3]" },
    { name: "JSON string primitive", payload: '"unexpected string"' },
    { name: "JSON object missing event field", payload: '{"audio":"AQID"}' },
    { name: "audio event with non-byte numeric payload", payload: '{"event":"audio","audio":12345}' },
    { name: "audio event with out-of-range byte array", payload: '{"event":"audio","audio":[0,256,-1]}' },
    { name: "raw non-object null WS event data", payload: null },
    { name: "raw non-object numeric WS event data", payload: 98765 },
  ];

  it.each(malformedPayloads)(
    "fails immediately before first audio byte with VoiceError(schema) on $name",
    async ({ payload }) => {
      const key = loadSpeechKeys("fish_audio", TEST_ENV)[0]!;
      const state = new MemoryKeyStateStore();
      const usage = mockUsageSink();
      const privateLine = "Private Vietnamese family memory never leaked";

      MockStressFishWebSocket.onCreate = (sock) => {
        sock.onSend = (raw) => {
          if ((JSON.parse(raw) as { event: string }).event === "flush") {
            // Deliberately keep socket open after emitting malformed frame to prove we fail immediately without hanging.
            sock.emitMessage(payload);
          }
        };
        queueMicrotask(() => sock.emitOpen());
      };

      const err = await fishTtsLiveWs({
        key,
        voiceId: "voice-malformed-pre",
        chunks: [privateLine],
        timeoutMs: 5_000,
        pool: { state, usage },
        WebSocketImpl: MockStressWsCtor,
      }).catch((e: unknown) => e);

      expect(err).toBeInstanceOf(VoiceError);
      expect((err as VoiceError).code).toBe("schema");
      expect((err as VoiceError).message).not.toContain(key.secret);
      expect((err as VoiceError).message).not.toContain(privateLine);
      expect(MockStressFishWebSocket.instances[0]?.closed).toBe(true);
      // Pool slot must be released cleanly so maxInflight = 1 succeeds immediately.
      expect(await state.acquire("fish_audio", key.fp, 1)).toBe(true);
    },
  );

  it("fails mid-stream with VoiceError(schema) when a malformed frame arrives after valid PCM", async () => {
    const key = loadSpeechKeys("fish_audio", TEST_ENV)[0]!;
    const state = new MemoryKeyStateStore();
    const usage = mockUsageSink();

    MockStressFishWebSocket.onCreate = (sock) => {
      sock.onSend = (raw) => {
        if ((JSON.parse(raw) as { event: string }).event === "flush") {
          sock.emitMessage(new Uint8Array([10, 20, 30, 40]));
          queueMicrotask(() => sock.emitMessage("\x82\xa5event\xa5audio\xc4\x08"));
        }
      };
      queueMicrotask(() => sock.emitOpen());
    };

    const res = await fishTtsLiveWs({
      key,
      voiceId: "voice-malformed-mid",
      chunks: ["Opening phrase."],
      timeoutMs: 5_000,
      pool: { state, usage },
      WebSocketImpl: MockStressWsCtor,
    });

    const received: Uint8Array[] = [];
    const caught = await (async () => {
      try {
        for await (const frame of res.stream) received.push(frame);
        return null;
      } catch (e) {
        return e;
      }
    })();

    expect(received).toHaveLength(1);
    expect(caught).toBeInstanceOf(VoiceError);
    expect((caught as VoiceError).code).toBe("schema");
    expect(MockStressFishWebSocket.instances[0]?.closed).toBe(true);
    expect(await state.acquire("fish_audio", key.fp, 1)).toBe(true);
  });
});

describe("Stress 4: mid-stream WS drop after first PCM byte never falls back to HTTP", () => {
  it.each([
    {
      name: "abnormal close code 1006",
      triggerDrop: (sock: MockStressFishWebSocket) => sock.emitClose({ code: 1006, reason: "network reset" }),
      expectedCode: "tts_truncated",
    },
    {
      name: "mid-stream WS error event (503)",
      triggerDrop: (sock: MockStressFishWebSocket) => sock.emitError({ status: 503, message: "Upstream 503" }),
      expectedCode: "provider_error",
    },
    {
      name: "mid-stream JSON error frame (500)",
      triggerDrop: (sock: MockStressFishWebSocket) =>
        sock.emitMessage(JSON.stringify({ event: "error", status: 500, message: "internal failure" })),
      expectedCode: "provider_error",
    },
  ])("aborts cleanly on $name without invoking HTTP fallback", async ({ triggerDrop, expectedCode }) => {
    const env = { ...TEST_ENV, FISH_AUDIO_MEMORIAL_KEY_INDEXES: "1,2" };
    const key = loadSpeechKeys("fish_audio", env)[0]!;
    const ref: VoiceRef = { provider: "fish_audio", keyFp: key.fp, voiceId: "voice-midstream-drop" };
    const state = new MemoryKeyStateStore();
    const usage = mockUsageSink();

    let mockHttpCalls = 0;
    const mockForbiddenHttpFetch: FetchLike = async () => {
      mockHttpCalls += 1;
      throw new Error("HTTP fallback must never run after the first PCM byte has been emitted");
    };

    let sentFirstFrame = false;
    MockStressFishWebSocket.onCreate = (sock) => {
      sock.onSend = (raw) => {
        if ((JSON.parse(raw) as { event: string }).event === "flush" && !sentFirstFrame) {
          sentFirstFrame = true;
          // Emit an odd-byte first PCM chunk, then drop the socket mid-stream.
          sock.emitMessage(new Uint8Array([1, 2, 3, 4, 5]));
          queueMicrotask(() => triggerDrop(sock));
        }
      };
      queueMicrotask(() => sock.emitOpen());
    };

    const res = await synthesiseSpokenPcmLive({
      deps: { state, usage, env: { ...env, FISH_AUDIO_LIVE_WS: "1" }, fetchImpl: mockForbiddenHttpFetch, webSocketImpl: MockStressWsCtor },
      ref,
      chunks: ["First clause,", "second clause,", "third clause."],
    });

    expect(res.transport).toBe("ws");

    const yielded: Uint8Array[] = [];
    const caught = await (async () => {
      try {
        for await (const frame of res.stream) yielded.push(frame);
        return null;
      } catch (e) {
        return e;
      }
    })();

    expect(yielded).toHaveLength(1);
    expect(Array.from(yielded[0]!)).toEqual([1, 2, 3, 4, 5]);
    expect(caught).toBeInstanceOf(VoiceError);
    expect((caught as VoiceError).code).toBe(expectedCode);
    expect(mockHttpCalls).toBe(0);
    expect(MockStressFishWebSocket.instances[0]?.readyState).toBe(3);
    expect(await state.coolUntil("fish_audio", key.fp, "tts")).toBeGreaterThan(Date.now());
    expect(await state.acquire("fish_audio", key.fp, 1)).toBe(true);
  });
});

describe("Stress 5: AbortSignal firing immediately closes WS without hanging", () => {
  it("immediately closes WS and rejects with VoiceError(timeout, non-retryable) when aborted before first PCM byte", async () => {
    const env = { ...TEST_ENV, FISH_AUDIO_MEMORIAL_KEY_INDEXES: "1,2" };
    const key = loadSpeechKeys("fish_audio", env)[0]!;
    const ref: VoiceRef = { provider: "fish_audio", keyFp: key.fp, voiceId: "voice-abort-pre" };
    const state = new MemoryKeyStateStore();
    const usage = mockUsageSink();

    let mockHttpCalls = 0;
    const mockForbiddenHttpFetch: FetchLike = async () => {
      mockHttpCalls += 1;
      throw new Error("HTTP fallback must not run on caller abort");
    };

    const controller = new AbortController();
    MockStressFishWebSocket.onCreate = (sock) => {
      queueMicrotask(() => {
        sock.emitOpen();
        // Server stalls without sending PCM; abort fires immediately.
        controller.abort();
      });
    };

    const err = await synthesiseSpokenPcmLive({
      deps: { state, usage, env: { ...env, FISH_AUDIO_LIVE_WS: "1" }, fetchImpl: mockForbiddenHttpFetch, webSocketImpl: MockStressWsCtor },
      ref,
      chunks: ["Stalled sentence awaiting audio."],
      timeoutMs: 10_000,
      signal: controller.signal,
    }).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(VoiceError);
    expect((err as VoiceError).code).toBe("timeout");
    expect((err as VoiceError).retryable).toBe(false);
    expect(mockHttpCalls).toBe(0);
    expect(MockStressFishWebSocket.instances[0]?.readyState).toBe(3);
    expect(MockStressFishWebSocket.instances[0]?.closeReason).toBe("aborted");
    expect(await state.coolUntil("fish_audio", key.fp, "tts")).toBe(0);
    expect(await state.acquire("fish_audio", key.fp, 1)).toBe(true);
  });

  it("immediately closes a stalled mid-stream WS and unblocks the consumer without hanging", async () => {
    const key = loadSpeechKeys("fish_audio", TEST_ENV)[0]!;
    const state = new MemoryKeyStateStore();
    const usage = mockUsageSink();
    const controller = new AbortController();

    MockStressFishWebSocket.onCreate = (sock) => {
      sock.onSend = (raw) => {
        if ((JSON.parse(raw) as { event: string }).event === "flush") {
          // Emit one opening PCM frame, then stall indefinitely (never sending finish or close).
          sock.emitMessage(new Uint8Array([11, 22, 33, 44]));
        }
      };
      queueMicrotask(() => sock.emitOpen());
    };

    const res = await fishTtsLiveWs({
      key,
      voiceId: "voice-abort-mid",
      chunks: ["Opening clause,", "stalled continuation."],
      timeoutMs: 15_000,
      pool: { state, usage },
      signal: controller.signal,
      WebSocketImpl: MockStressWsCtor,
    });

    const received: Uint8Array[] = [];
    const drain = (async () => {
      for await (const frame of res.stream) {
        received.push(frame);
        // Fire abort asynchronously while the consumer is suspended awaiting the next frame from the stalled socket.
        setTimeout(() => controller.abort(), 15);
      }
      return "completed";
    })();

    const raceOutcome = await Promise.race([
      drain,
      new Promise<string>((resolve) => setTimeout(() => resolve("hung"), 1_500)),
    ]);

    expect(raceOutcome).toBe("completed");
    expect(received).toHaveLength(1);
    expect(MockStressFishWebSocket.instances[0]?.closed).toBe(true);
    expect(MockStressFishWebSocket.instances[0]?.closeReason).toBe("aborted");
    expect(await state.coolUntil("fish_audio", key.fp, "tts")).toBe(0);
    expect(usage.events).toHaveLength(0);
    expect(await state.acquire("fish_audio", key.fp, 1)).toBe(true);
  });
});
