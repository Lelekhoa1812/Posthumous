import { afterEach, describe, expect, it, vi } from "vitest";
import {
  PcmInt16Decoder,
  PcmStreamPlayerError,
  PlayedTimeTracker,
  StreamResampler,
  computePlayedMs,
  createPcmStreamPlayer,
  parseStreamingWavHeader,
} from "@/lib/talk/stream-player";

const PLACEHOLDER_SIZE = 0xffff_ffff;

function ascii(text: string): Uint8Array {
  return Uint8Array.from(text, (ch) => ch.charCodeAt(0));
}

function u16le(value: number): Uint8Array {
  const out = new Uint8Array(2);
  new DataView(out.buffer).setUint16(0, value, true);
  return out;
}

function u32le(value: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value, true);
  return out;
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

function infoSubChunk(id: string, value: string): Uint8Array {
  const body = concat([ascii(value), new Uint8Array([0])]);
  const pad = body.byteLength % 2 === 1 ? new Uint8Array([0]) : new Uint8Array(0);
  return concat([ascii(id), u32le(body.byteLength), body, pad]);
}

function buildStreamingWav(opts: {
  sampleRate?: number;
  channels?: number;
  bitsPerSample?: number;
  audioFormat?: number;
  includeInfo?: boolean;
  icmt?: string;
  isft?: string;
  includeFmt?: boolean;
  streamingPlaceholder?: boolean;
  pcmPayload?: Uint8Array;
} = {}): Uint8Array {
  const sampleRate = opts.sampleRate ?? 24_000;
  const channels = opts.channels ?? 1;
  const bitsPerSample = opts.bitsPerSample ?? 16;
  const audioFormat = opts.audioFormat ?? 1;
  const blockAlign = channels * (bitsPerSample / 8);
  const byteRate = sampleRate * blockAlign;
  const payload = opts.pcmPayload ?? new Uint8Array([0x00, 0x01, 0xff, 0x7f]);

  const chunks: Uint8Array[] = [];
  if (opts.includeFmt !== false) {
    chunks.push(
      concat([
        ascii("fmt "),
        u32le(16),
        u16le(audioFormat),
        u16le(channels),
        u32le(sampleRate),
        u32le(byteRate),
        u16le(blockAlign),
        u16le(bitsPerSample),
      ]),
    );
  }
  if (opts.includeInfo !== false) {
    const icmt = opts.icmt ?? "AI_REPRESENTATION: AI-generated synthetic voice";
    const isft = opts.isft ?? "posthumous-tts/fish_audio/s3-pro-free";
    const listBody = concat([
      ascii("INFO"),
      ...(icmt ? [infoSubChunk("ICMT", icmt)] : []),
      ...(isft ? [infoSubChunk("ISFT", isft)] : []),
    ]);
    const listPad = listBody.byteLength % 2 === 1 ? new Uint8Array([0]) : new Uint8Array(0);
    chunks.push(concat([ascii("LIST"), u32le(listBody.byteLength), listBody, listPad]));
  }

  const dataSize = opts.streamingPlaceholder === false ? payload.byteLength : PLACEHOLDER_SIZE;
  chunks.push(concat([ascii("data"), u32le(dataSize), payload]));
  const body = concat(chunks);
  const riffSize = opts.streamingPlaceholder === false ? 4 + body.byteLength : PLACEHOLDER_SIZE;
  return concat([ascii("RIFF"), u32le(riffSize), ascii("WAVE"), body]);
}

describe("parseStreamingWavHeader: chunked streaming headers and AI provenance enforcement", () => {
  it("parses a streaming WAV header with LIST/INFO provenance in one pass", () => {
    const wav = buildStreamingWav({ sampleRate: 24_000, channels: 1, streamingPlaceholder: true });
    const result = parseStreamingWavHeader(wav);
    expect(result.status).toBe("ok");
    if (result.status === "ok") {
      expect(result.header.sampleRate).toBe(24_000);
      expect(result.header.channels).toBe(1);
      expect(result.header.bitsPerSample).toBe(16);
      expect(result.header.blockAlign).toBe(2);
      expect(result.header.dataSize).toBe(PLACEHOLDER_SIZE);
      expect(result.header.dataOffset).toBe(wav.byteLength - 4);
      expect(result.header.provenance.icmt).toContain("AI_REPRESENTATION");
      expect(result.header.provenance.isft).toBe("posthumous-tts/fish_audio/s3-pro-free");
    }
  });

  it("handles arbitrarily split headers byte-by-byte and at irregular chunk sizes", () => {
    const wav = buildStreamingWav({ sampleRate: 24_000, streamingPlaceholder: true });
    const full = parseStreamingWavHeader(wav);
    expect(full.status).toBe("ok");
    if (full.status !== "ok") return;

    // Byte-by-byte arrival: returns need_more until the exact final byte of the `data` chunk header arrives.
    for (let len = 1; len < full.header.dataOffset; len += 1) {
      expect(parseStreamingWavHeader(wav.subarray(0, len))).toEqual({ status: "need_more" });
    }
    const atBoundary = parseStreamingWavHeader(wav.subarray(0, full.header.dataOffset));
    expect(atBoundary).toEqual(full);

    // 7-byte irregular network chunks across fmt, LIST/INFO, and data header.
    let acc: Uint8Array = new Uint8Array(0);
    let parsedAt = -1;
    for (let offset = 0; offset < wav.byteLength; offset += 7) {
      const piece = wav.subarray(offset, Math.min(wav.byteLength, offset + 7));
      acc = concat([acc, piece]);
      const res = parseStreamingWavHeader(acc);
      if (res.status === "ok") {
        parsedAt = res.header.dataOffset;
        expect(res.header.provenance.isft).toBe("posthumous-tts/fish_audio/s3-pro-free");
        break;
      }
      expect(res.status).toBe("need_more");
    }
    expect(parsedAt).toBe(full.header.dataOffset);
  });

  it("rejects WAV streams without LIST/INFO AI provenance before emitting audio", () => {
    const noInfo = buildStreamingWav({ includeInfo: false });
    expect(parseStreamingWavHeader(noInfo)).toEqual({ status: "error", reason: "missing_ai_provenance" });

    const wrongComment = buildStreamingWav({ icmt: "Just a regular recording", isft: "audacity" });
    expect(parseStreamingWavHeader(wrongComment)).toEqual({ status: "error", reason: "missing_ai_provenance" });

    const missingGenerator = buildStreamingWav({ icmt: "AI_REPRESENTATION: synthetic", isft: "" });
    expect(parseStreamingWavHeader(missingGenerator)).toEqual({ status: "error", reason: "missing_ai_provenance" });
  });

  it("rejects non-RIFF, non-WAVE, missing fmt, and unsupported audio formats", () => {
    expect(parseStreamingWavHeader(ascii("OggS1234567890"))).toEqual({ status: "error", reason: "not_riff" });
    expect(parseStreamingWavHeader(concat([ascii("RIFF"), u32le(100), ascii("AVI ")]))).toEqual({
      status: "error",
      reason: "not_wave",
    });
    expect(parseStreamingWavHeader(buildStreamingWav({ includeFmt: false }))).toEqual({
      status: "error",
      reason: "missing_fmt",
    });
    expect(parseStreamingWavHeader(buildStreamingWav({ audioFormat: 3 }))).toEqual({
      status: "error",
      reason: "unsupported_format",
    });
    expect(parseStreamingWavHeader(buildStreamingWav({ bitsPerSample: 8 }))).toEqual({
      status: "error",
      reason: "unsupported_format",
    });
  });
});

describe("PcmInt16Decoder: odd-byte safe Int16 LE -> Float32 conversion", () => {
  it("converts Int16 LE chunks split on odd byte boundaries identically to unsplit input", () => {
    const expectedInt16 = [-32768, -16384, -1, 0, 1, 16384, 32767, -12345, 23456];
    const raw = new Uint8Array(expectedInt16.length * 2);
    const view = new DataView(raw.buffer);
    expectedInt16.forEach((sample, i) => view.setInt16(i * 2, sample, true));

    const reference = new PcmInt16Decoder(1).decode(raw);

    // Split with odd sizes (1, 3, 1, 5, 3, 5 bytes) so every sample boundary crosses chunks.
    const decoder = new PcmInt16Decoder(1);
    const cuts = [1, 4, 5, 10, 13, raw.byteLength];
    const collected: number[] = [];
    let prev = 0;
    for (const end of cuts) {
      const out = decoder.decode(raw.subarray(prev, end));
      for (const s of out) collected.push(s);
      prev = end;
    }

    expect(decoder.pendingBytes).toBe(0);
    expect(collected).toHaveLength(expectedInt16.length);
    for (let i = 0; i < reference.length; i += 1) {
      expect(collected[i]).toBeCloseTo(reference[i]!, 7);
    }
    expect(collected[0]).toBe(-1);
    expect(collected[3]).toBe(0);
    expect(collected[6]).toBeCloseTo(32767 / 32768, 7);
  });

  it("retains pending trailing odd byte until the next chunk arrives and downmixes stereo", () => {
    const mono = new PcmInt16Decoder(1);
    expect(mono.decode(new Uint8Array([0x00]))).toHaveLength(0);
    expect(mono.pendingBytes).toBe(1);
    const completed = mono.decode(new Uint8Array([0x40])); // 0x4000 = +16384 = +0.5
    expect(mono.pendingBytes).toBe(0);
    expect(completed).toHaveLength(1);
    expect(completed[0]).toBeCloseTo(0.5, 7);

    // Stereo: left = +16384 (+0.5), right = -16384 (-0.5) -> mono = 0.0, split across 3 + 1 bytes.
    const stereo = new PcmInt16Decoder(2);
    const frame = new Uint8Array(4);
    const dv = new DataView(frame.buffer);
    dv.setInt16(0, 16384, true);
    dv.setInt16(2, -16384, true);
    expect(stereo.decode(frame.subarray(0, 3))).toHaveLength(0);
    expect(stereo.pendingBytes).toBe(3);
    const mixed = stereo.decode(frame.subarray(3));
    expect(mixed).toHaveLength(1);
    expect(mixed[0]).toBeCloseTo(0, 7);
  });
});

describe("StreamResampler and PlayedTimeTracker", () => {
  it("passes through unchanged when sample rates match and upsamples cleanly when mismatched", () => {
    const passthrough = new StreamResampler(24_000, 24_000);
    const samples = new Float32Array([0.1, 0.2, 0.3, 0.4]);
    expect(passthrough.process(samples)).toBe(samples);

    const upsampler = new StreamResampler(24_000, 48_000);
    const first = upsampler.process(new Float32Array([0, 1]));
    const second = upsampler.process(new Float32Array([0, -1]));
    expect(first.length + second.length).toBeGreaterThanOrEqual(6);
    expect(first[0]).toBeCloseTo(0, 6);
    expect(first[1]).toBeCloseTo(0.5, 6);
    expect(first[2]).toBeCloseTo(1, 6);
  });

  it("tracks exact playedMs from worklet reports with bounded clock interpolation", () => {
    expect(computePlayedMs(24_000, 24_000)).toBe(1_000);
    expect(computePlayedMs(12_000, 24_000)).toBe(500);
    expect(computePlayedMs(0, 24_000)).toBe(0);

    const tracker = new PlayedTimeTracker(24_000);
    // Push 1.0 s of audio at t = 1000 ms.
    tracker.onPush(24_000, 1_000);
    expect(tracker.totalPushedMs).toBe(1_000);

    // 40 ms elapsed before first worklet progress tick -> interpolated to 40 ms.
    expect(tracker.currentPlayedMs(1_040)).toBe(40);

    // Worklet reports 2,400 samples (100 ms) at t = 1105 ms.
    tracker.onWorkletProgress(2_400, 1_105);
    expect(tracker.currentPlayedMs(1_105)).toBe(100);
    expect(tracker.currentPlayedMs(1_130)).toBe(125);

    // Interpolation is strictly clamped to pushed audio duration (never overshoots buffered samples).
    expect(tracker.currentPlayedMs(5_000)).toBe(1_000);

    // Barge-in stop snaps to exact final worklet sample count (e.g. 6,000 samples = 250 ms) and stops advancing.
    const stoppedMs = tracker.onStop(6_000);
    expect(stoppedMs).toBe(250);
    expect(tracker.currentPlayedMs(9_999)).toBe(250);
  });

  it("maintains exact phase continuity across fragmented chunks for 24 kHz -> 44.1 kHz sine resampling with zero boundary click", () => {
    const fromRate = 24_000;
    const toRate = 44_100;
    const freqHz = 440;
    const totalInputSamples = 4_800; // 200 ms at 24 kHz

    const sine = new Float32Array(totalInputSamples);
    for (let n = 0; n < totalInputSamples; n += 1) {
      sine[n] = Math.sin((2 * Math.PI * freqHz * n) / fromRate);
    }

    // Continuous single-shot baseline.
    const baselineResampler = new StreamResampler(fromRate, toRate);
    const baseline = baselineResampler.process(sine);

    // Fragmented streaming chunks across irregular, prime, and single-sample boundaries.
    const streamResampler = new StreamResampler(fromRate, toRate);
    const chunkSizes = [1, 2, 3, 7, 13, 29, 31, 64, 113, 147, 257, 509];
    const pieces: Float32Array[] = [];
    let offset = 0;
    let sizeIdx = 0;
    while (offset < sine.length) {
      const len = Math.min(chunkSizes[sizeIdx % chunkSizes.length]!, sine.length - offset);
      pieces.push(streamResampler.process(sine.subarray(offset, offset + len)));
      offset += len;
      sizeIdx += 1;
    }

    const totalOut = pieces.reduce((sum, p) => sum + p.length, 0);
    const streamed = new Float32Array(totalOut);
    let writePos = 0;
    for (const piece of pieces) {
      streamed.set(piece, writePos);
      writePos += piece.length;
    }

    // Exact output sample count and sample-for-sample identity with the continuous baseline.
    expect(streamed.length).toBe(baseline.length);
    let maxAbsError = 0;
    for (let i = 0; i < baseline.length; i += 1) {
      const err = Math.abs(streamed[i]! - baseline[i]!);
      if (err > maxAbsError) maxAbsError = err;
    }
    expect(maxAbsError).toBeLessThan(1e-6);

    // Max sample-to-sample jump across the entire fragmented stream matches continuous sine slope.
    let baselineMaxJump = 0;
    let streamedMaxJump = 0;
    for (let i = 1; i < baseline.length; i += 1) {
      const bJump = Math.abs(baseline[i]! - baseline[i - 1]!);
      const sJump = Math.abs(streamed[i]! - streamed[i - 1]!);
      if (bJump > baselineMaxJump) baselineMaxJump = bJump;
      if (sJump > streamedMaxJump) streamedMaxJump = sJump;
    }
    const theoreticalMaxJump = (2 * Math.PI * freqHz) / toRate;
    expect(streamedMaxJump).toBeCloseTo(baselineMaxJump, 6);
    expect(streamedMaxJump).toBeLessThanOrEqual(theoreticalMaxJump + 1e-4);

    // reset() clears fractional phase and trailing sample cleanly for the next utterance.
    streamResampler.reset();
    const restarted = streamResampler.process(sine.subarray(0, 120));
    const fresh = new StreamResampler(fromRate, toRate).process(sine.subarray(0, 120));
    expect(restarted.length).toBe(fresh.length);
    for (let i = 0; i < fresh.length; i += 1) {
      expect(restarted[i]).toBeCloseTo(fresh[i]!, 6);
    }
  });
});

class MockGainParam {
  value = 1;
  cancelScheduledValues(): void {}
  setValueAtTime(v: number): void {
    this.value = v;
  }
  linearRampToValueAtTime(v: number): void {
    this.value = v;
  }
  setTargetAtTime(v: number): void {
    this.value = v;
  }
}

class MockGainNode {
  readonly gain = new MockGainParam();
  connect(dest: unknown): unknown {
    return dest;
  }
  disconnect(): void {}
}

class MockWorkletPort {
  onmessage: ((event: MessageEvent) => void) | null = null;
  pushedSamples = 0;
  postMessage(message: { type: string; samples?: Float32Array }): void {
    if (message.type === "push" && message.samples) {
      this.pushedSamples += message.samples.length;
    } else if (message.type === "end") {
      queueMicrotask(() => {
        this.onmessage?.({
          data: { type: "ended", playedSamples: this.pushedSamples, underrunCount: 0 },
        } as MessageEvent);
      });
    } else if (message.type === "flush") {
      this.onmessage?.({
        data: { type: "flushed", playedSamples: this.pushedSamples, underrunCount: 0 },
      } as MessageEvent);
    }
  }
}

class MockWorkletNode {
  readonly port = new MockWorkletPort();
  connect(dest: unknown): unknown {
    return dest;
  }
  disconnect(): void {}
}

class MockSafariAudioContext {
  readonly sampleRate: number;
  currentTime = 0;
  state: AudioContextState | "interrupted";
  resumeCalls = 0;
  private readonly onResume: () => Promise<void>;
  readonly destination = { kind: "mock-destination" };
  readonly audioWorklet = {
    addModule: async () => undefined,
  };

  constructor(opts: {
    sampleRate?: number;
    initialState?: AudioContextState | "interrupted";
    onResume?: () => Promise<void>;
  } = {}) {
    this.sampleRate = opts.sampleRate ?? 44_100;
    this.state = opts.initialState ?? "suspended";
    this.onResume =
      opts.onResume ??
      (async () => {
        this.state = "running";
      });
  }

  createGain(): MockGainNode {
    return new MockGainNode();
  }

  async resume(): Promise<void> {
    this.resumeCalls += 1;
    await this.onResume();
  }

  async close(): Promise<void> {
    this.state = "closed";
  }
}

function streamOf(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

describe("PcmStreamPlayer: Safari/iOS AudioContext resume and lifecycle hardening", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("resumes a suspended or iOS-interrupted AudioContext cleanly before streaming 24 kHz -> 44.1 kHz playback", async () => {
    vi.stubGlobal("AudioContext", MockSafariAudioContext);
    vi.stubGlobal("AudioWorkletNode", MockWorkletNode);

    for (const initialState of ["suspended", "interrupted"] as const) {
      const ctx = new MockSafariAudioContext({ sampleRate: 44_100, initialState });
      const player = await createPcmStreamPlayer({ audioContext: ctx as unknown as AudioContext });
      const pcm = new Uint8Array(480 * 2); // 20 ms at 24 kHz
      const wav = buildStreamingWav({ sampleRate: 24_000, pcmPayload: pcm });

      const result = await player.playStream(streamOf(wav));
      expect(ctx.resumeCalls).toBe(1);
      expect(ctx.state).toBe("running");
      expect(result.aborted).toBe(false);
      expect(result.header.provenance.icmt).toContain("AI_REPRESENTATION");
      await player.dispose();
    }
  });

  it("rejects with context_suspended and cancels the stream body when resume fails to reach running state", async () => {
    vi.stubGlobal("AudioContext", MockSafariAudioContext);
    vi.stubGlobal("AudioWorkletNode", MockWorkletNode);

    const ctx = new MockSafariAudioContext({
      sampleRate: 44_100,
      initialState: "suspended",
      onResume: async () => {
        // Simulates Safari autoplay policy refusing to transition out of suspended.
      },
    });
    const player = await createPcmStreamPlayer({ audioContext: ctx as unknown as AudioContext });

    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      cancel() {
        cancelled = true;
      },
    });

    await expect(player.playStream(body)).rejects.toMatchObject({
      name: "PcmStreamPlayerError",
      reason: "context_suspended",
    } satisfies Partial<PcmStreamPlayerError>);
    expect(ctx.resumeCalls).toBe(1);
    expect(cancelled).toBe(true);
    await player.dispose();
  });

  it("falls back to default device sample rate when AudioContext rejects a 24 kHz constructor option", async () => {
    class MockRateConstrainedAudioContext extends MockSafariAudioContext {
      constructor(options?: AudioContextOptions) {
        if (options?.sampleRate === 24_000) {
          throw new RangeError("Hardware does not support 24000 Hz");
        }
        super({ sampleRate: 48_000, initialState: "running" });
      }
    }
    vi.stubGlobal("AudioContext", MockRateConstrainedAudioContext);
    vi.stubGlobal("AudioWorkletNode", MockWorkletNode);

    const player = await createPcmStreamPlayer();
    const wav = buildStreamingWav({ sampleRate: 24_000, pcmPayload: new Uint8Array(240 * 2) });
    const result = await player.playStream(streamOf(wav));
    expect(result.aborted).toBe(false);
    await player.dispose();
  });

  it("resolves bargeInStop cleanly when interrupted immediately by stopImmediate", async () => {
    vi.stubGlobal("AudioContext", MockSafariAudioContext);
    vi.stubGlobal("AudioWorkletNode", MockWorkletNode);

    const ctx = new MockSafariAudioContext({ sampleRate: 24_000, initialState: "running" });
    const player = await createPcmStreamPlayer({ audioContext: ctx as unknown as AudioContext });

    const bargeInPromise = player.bargeInStop();
    player.stopImmediate();
    const res = await bargeInPromise;
    expect(res.playedMs).toBe(0);
    await player.dispose();
  });

  it("applies worklet backpressure on >15s segments so zero samples are dropped", async () => {
    vi.stubGlobal("AudioContext", MockSafariAudioContext);

    const capacity = 4_096;
    let maxBuffered = 0;
    let dropped = 0;
    let pushedTotal = 0;
    let playedTotal = 0;
    const portBox: { current: MockBackpressurePort | null } = { current: null };

    class MockBackpressurePort {
      onmessage: ((event: MessageEvent) => void) | null = null;
      constructor() {
        portBox.current = this;
      }
      postMessage(message: { type: string; samples?: Float32Array }): void {
        if (message.type === "push" && message.samples) {
          const buffered = pushedTotal - playedTotal;
          if (buffered + message.samples.length > capacity) {
            dropped += buffered + message.samples.length - capacity;
          }
          pushedTotal += message.samples.length;
          maxBuffered = Math.max(maxBuffered, pushedTotal - playedTotal);
        } else if (message.type === "end") {
          queueMicrotask(() => {
            playedTotal = pushedTotal;
            this.onmessage?.({
              data: { type: "ended", playedSamples: playedTotal, underrunCount: 0, droppedSamples: dropped },
            } as MessageEvent);
          });
        }
      }
      advance(samples: number): void {
        playedTotal = Math.min(pushedTotal, playedTotal + samples);
        this.onmessage?.({
          data: {
            type: "progress",
            playedSamples: playedTotal,
            bufferedSamples: pushedTotal - playedTotal,
            underrunCount: 0,
            droppedSamples: dropped,
          },
        } as MessageEvent);
      }
    }
    class MockBackpressureWorkletNode {
      readonly port = new MockBackpressurePort();
      connect(dest: unknown): unknown {
        return dest;
      }
      disconnect(): void {}
    }
    vi.stubGlobal("AudioWorkletNode", MockBackpressureWorkletNode);

    const ctx = new MockSafariAudioContext({ sampleRate: 24_000, initialState: "running" });
    const player = await createPcmStreamPlayer({
      audioContext: ctx as unknown as AudioContext,
      capacitySamples: capacity,
    });

    // Stream 16,384 samples (4x ring capacity!) in one cached chunk.
    const totalSamples = 16_384;
    const wav = buildStreamingWav({ sampleRate: 24_000, pcmPayload: new Uint8Array(totalSamples * 2) });
    const playPromise = player.playStream(streamOf(wav));

    // Pump simulated worklet progress ticks until all 16,384 samples drain.
    for (let step = 0; step < 32; step += 1) {
      await new Promise((r) => setTimeout(r, 2));
      portBox.current?.advance(1_024);
    }

    const result = await playPromise;
    expect(result.aborted).toBe(false);
    expect(result.droppedSamples).toBe(0);
    expect(dropped).toBe(0);
    expect(pushedTotal).toBe(totalSamples);
    expect(maxBuffered).toBeLessThanOrEqual(Math.floor(capacity * 0.75));
    await player.dispose();
  });

  it("rejects playStream with context_suspended when MediaStream AEC <audio>.play() rejects with NotAllowedError", async () => {
    class MockAecCtx extends MockSafariAudioContext {
      createMediaStreamDestination() {
        return { stream: { getTracks: () => [{ stop: vi.fn() }] } };
      }
    }
    vi.stubGlobal("AudioContext", MockAecCtx);
    vi.stubGlobal("AudioWorkletNode", MockWorkletNode);

    const mockAudioEl = {
      autoplay: false,
      paused: true,
      srcObject: null as unknown,
      setAttribute: vi.fn(),
      play: vi.fn(async () => {
        throw new DOMException("NotAllowedError", "NotAllowedError");
      }),
      pause: vi.fn(),
    };
    vi.stubGlobal("document", { createElement: () => mockAudioEl });

    const ctx = new MockAecCtx({ sampleRate: 24_000, initialState: "running" });
    const player = await createPcmStreamPlayer({
      audioContext: ctx as unknown as AudioContext,
      useMediaStreamAec: true,
    });

    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      cancel() {
        cancelled = true;
      },
    });
    await expect(player.playStream(body)).rejects.toMatchObject({
      name: "PcmStreamPlayerError",
      reason: "context_suspended",
    });
    expect(cancelled).toBe(true);
    await player.dispose();
  });

  it("recovers from AudioContext statechange -> interrupted during playback and removes listener on dispose", async () => {
    const listeners = new Set<() => void>();
    class MockInterruptibleCtx extends MockSafariAudioContext {
      addEventListener(type: string, cb: () => void) {
        if (type === "statechange") listeners.add(cb);
      }
      removeEventListener(type: string, cb: () => void) {
        if (type === "statechange") listeners.delete(cb);
      }
    }
    vi.stubGlobal("AudioContext", MockInterruptibleCtx);

    const lastPortBox: {
      current: { onmessage: ((e: MessageEvent) => void) | null; postMessage: (m: { type: string }) => void } | null;
    } = { current: null };
    class MockHoldNode {
      readonly port = {
        onmessage: null as ((e: MessageEvent) => void) | null,
        postMessage(m: { type: string }) {
          if (m.type === "end") {
            // hold open until test emits ended
          }
        },
      };
      constructor() {
        lastPortBox.current = this.port;
      }
      connect(dest: unknown): unknown {
        return dest;
      }
      disconnect(): void {}
    }
    vi.stubGlobal("AudioWorkletNode", MockHoldNode);

    const ctx = new MockInterruptibleCtx({ sampleRate: 24_000, initialState: "running" });
    const player = await createPcmStreamPlayer({ audioContext: ctx as unknown as AudioContext });
    expect(listeners.size).toBe(1);

    const wav = buildStreamingWav({ sampleRate: 24_000, pcmPayload: new Uint8Array(480 * 2) });
    const playPromise = player.playStream(streamOf(wav));
    await new Promise((r) => setTimeout(r, 5));

    // Simulate iOS interruption -> statechange listener calls ctx.resume().
    ctx.state = "interrupted";
    for (const cb of listeners) cb();
    expect(ctx.resumeCalls).toBe(1);
    expect(ctx.state).toBe("running");

    lastPortBox.current?.onmessage?.({ data: { type: "ended", playedSamples: 480, underrunCount: 0 } } as MessageEvent);
    await playPromise;

    await player.dispose();
    expect(listeners.size).toBe(0);
  });
});
