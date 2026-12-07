import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TalkLine } from "@posthumous/contracts";
import { isBackchannelOrNonSpeech, isDecisiveInterruption } from "@/lib/talk/false-barge-in";
import {
  BARGE_IN_FADE_MS,
  PCM_DEFAULT_SAMPLE_RATE,
  PlayedTimeTracker,
  createPcmStreamPlayer,
  shouldUseMediaStreamAec,
} from "@/lib/talk/stream-player";
import { resolveBargeInState } from "@/components/talk/talk-room";

// ---------------------------------------------------------------------------------------------------------------------
// Named Web Audio & WAV stream test mocks (Invariant 8: test-only)
// ---------------------------------------------------------------------------------------------------------------------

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

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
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
  const body = concatBytes([ascii(value), new Uint8Array([0])]);
  const pad = body.byteLength % 2 === 1 ? new Uint8Array([0]) : new Uint8Array(0);
  return concatBytes([ascii(id), u32le(body.byteLength), body, pad]);
}

function buildVerifiedWavHeader(sampleRate = PCM_DEFAULT_SAMPLE_RATE): Uint8Array {
  const channels = 1;
  const bitsPerSample = 16;
  const blockAlign = channels * (bitsPerSample / 8);
  const byteRate = sampleRate * blockAlign;
  const listBody = concatBytes([
    ascii("INFO"),
    infoSubChunk("ICMT", "AI_REPRESENTATION: AI-generated synthetic voice"),
    infoSubChunk("ISFT", "posthumous-tts/fish_audio/s3-pro-free"),
  ]);
  const listPad = listBody.byteLength % 2 === 1 ? new Uint8Array([0]) : new Uint8Array(0);
  const body = concatBytes([
    ascii("fmt "),
    u32le(16),
    u16le(1),
    u16le(channels),
    u32le(sampleRate),
    u32le(byteRate),
    u16le(blockAlign),
    u16le(bitsPerSample),
    ascii("LIST"),
    u32le(listBody.byteLength),
    listBody,
    listPad,
    ascii("data"),
    u32le(PLACEHOLDER_SIZE),
  ]);
  return concatBytes([ascii("RIFF"), u32le(PLACEHOLDER_SIZE), ascii("WAVE"), body]);
}

function createControlledByteStream() {
  let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    start(ctrl) {
      controller = ctrl;
    },
    cancel() {
      cancelled = true;
    },
  });
  return {
    stream,
    push(chunk: Uint8Array) {
      controller?.enqueue(chunk);
    },
    close() {
      controller?.close();
    },
    get cancelled() {
      return cancelled;
    },
  };
}

class MockGainParam {
  value = 1;
  readonly ops: Array<{ kind: string; value?: number }> = [];

  cancelScheduledValues(): void {
    this.ops.push({ kind: "cancel" });
  }
  setValueAtTime(v: number): void {
    this.value = v;
    this.ops.push({ kind: "setValue", value: v });
  }
  linearRampToValueAtTime(v: number): void {
    this.value = v;
    this.ops.push({ kind: "linearRamp", value: v });
  }
  setTargetAtTime(v: number): void {
    this.value = v;
    this.ops.push({ kind: "setTarget", value: v });
  }
}

class MockGainNode {
  readonly gain = new MockGainParam();
  readonly connectedTargets: unknown[] = [];

  connect(dest: unknown): unknown {
    this.connectedTargets.push(dest);
    return dest;
  }
  disconnect(): void {
    this.connectedTargets.length = 0;
  }
}

class MockHoldWorkletPort {
  onmessage: ((event: MessageEvent) => void) | null = null;
  pushedSamples = 0;
  flushCount = 0;
  endCount = 0;
  pauseCount = 0;
  resumeCount = 0;
  endedReceived = false;

  postMessage(message: { type: string; samples?: Float32Array }): void {
    if (message.type === "push" && message.samples) {
      this.pushedSamples += message.samples.length;
    } else if (message.type === "pause") {
      this.pauseCount += 1;
      this.onmessage?.({
        data: { type: "paused", playedSamples: 0, bufferedSamples: this.pushedSamples, underrunCount: 0 },
      } as MessageEvent);
    } else if (message.type === "resume") {
      this.resumeCount += 1;
      this.onmessage?.({
        data: { type: "resumed", playedSamples: 0, bufferedSamples: this.pushedSamples, underrunCount: 0 },
      } as MessageEvent);
    } else if (message.type === "end") {
      this.endCount += 1;
      this.endedReceived = true;
    } else if (message.type === "flush") {
      this.flushCount += 1;
      this.pushedSamples = 0;
      this.endedReceived = false;
      this.onmessage?.({
        data: { type: "flushed", playedSamples: 0, underrunCount: 0 },
      } as MessageEvent);
    }
  }

  emitProgress(playedSamples: number): void {
    this.onmessage?.({
      data: {
        type: "progress",
        playedSamples,
        bufferedSamples: Math.max(0, this.pushedSamples - playedSamples),
        underrunCount: 0,
      },
    } as MessageEvent);
  }

  emitEnded(playedSamples = this.pushedSamples): void {
    this.onmessage?.({
      data: { type: "ended", playedSamples, underrunCount: 0 },
    } as MessageEvent);
  }
}

let lastMockWorkletNode: MockHoldWorkletNode | null = null;

class MockHoldWorkletNode {
  readonly port = new MockHoldWorkletPort();
  constructor() {
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- the mock records its latest instance for assertions
    lastMockWorkletNode = this;
  }
  connect(dest: unknown): unknown {
    return dest;
  }
  disconnect(): void {}
}

class MockHoldAudioContext {
  readonly sampleRate: number;
  currentTime = 0;
  state: AudioContextState = "running";
  suspendCalls = 0;
  resumeCalls = 0;
  mediaDestCreated = 0;
  readonly destination = { kind: "mock-destination" };
  readonly gainNode = new MockGainNode();
  readonly audioWorklet = {
    addModule: async () => undefined,
  };

  constructor(sampleRate = PCM_DEFAULT_SAMPLE_RATE) {
    this.sampleRate = sampleRate;
  }

  createGain(): MockGainNode {
    return this.gainNode;
  }

  createMediaStreamDestination(): MediaStreamAudioDestinationNode {
    this.mediaDestCreated += 1;
    const fakeStream = {
      getTracks: () => [{ stop: vi.fn() }],
    };
    return { stream: fakeStream } as unknown as MediaStreamAudioDestinationNode;
  }

  async suspend(): Promise<void> {
    this.suspendCalls += 1;
    this.state = "suspended";
  }

  async resume(): Promise<void> {
    this.resumeCalls += 1;
    this.state = "running";
  }

  async close(): Promise<void> {
    this.state = "closed";
  }
}

function makeLine(voice: "SPEAK" | "TEXT_ONLY", text = "sample"): TalkLine {
  return {
    kind: voice === "SPEAK" ? "DIRECT" : "UNKNOWN",
    language: "en",
    voice,
    text,
    sources: [],
  };
}

afterEach(() => {
  lastMockWorkletNode = null;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// ---------------------------------------------------------------------------------------------------------------------
// 1. Mid-Sentence PCM Backchannel Resume (pauseForHold / resumeFromHold / bargeInStop)
// ---------------------------------------------------------------------------------------------------------------------

describe("Wave 14A — Mid-sentence PCM backchannel hold & resume without re-fetch", () => {
  it("freezes PlayedTimeTracker during hold and continues from exact paused ms on resume", () => {
    const tracker = new PlayedTimeTracker(24_000);
    // Push 2.0 s of PCM at t = 1000 ms.
    tracker.onPush(48_000, 1_000);
    // Worklet reports 7,200 samples (300 ms) at t = 1300 ms.
    tracker.onWorkletProgress(7_200, 1_300);
    expect(tracker.currentPlayedMs(1_325)).toBe(325);

    // Pause for backchannel hold at t = 1325 ms -> frozen at 325 ms.
    expect(tracker.onPause(1_325)).toBe(325);
    // Additional tail bytes pushed during hold must NOT unpause or advance playedMs.
    tracker.onPush(24_000, 1_500);
    expect(tracker.totalPushedMs).toBe(3_000);
    expect(tracker.currentPlayedMs(2_500)).toBe(325);

    // Resume after 1,175 ms hold at t = 2500 ms -> continues smoothly from 325 ms (never jumps to 1500 ms).
    tracker.onResume(2_500);
    expect(tracker.currentPlayedMs(2_500)).toBe(325);
    expect(tracker.currentPlayedMs(2_575)).toBe(400);
  });

  it("suspends active PCM in place on pauseForHold and resumes seamlessly on backchannel without flushing or re-fetching", async () => {
    vi.stubGlobal("AudioContext", MockHoldAudioContext);
    vi.stubGlobal("AudioWorkletNode", MockHoldWorkletNode);

    const ctx = new MockHoldAudioContext(24_000);
    const player = await createPcmStreamPlayer({ audioContext: ctx as unknown as AudioContext });
    const worklet = lastMockWorkletNode!;
    const controlled = createControlledByteStream();

    let firstAudioCalled = 0;
    const playPromise = player.playStream(controlled.stream, {
      onFirstAudio: () => {
        firstAudioCalled += 1;
      },
    });

    // Stream header + first 1.0 s of PCM (24,000 samples = 48,000 bytes).
    controlled.push(buildVerifiedWavHeader(24_000));
    controlled.push(new Uint8Array(24_000 * 2));
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(firstAudioCalled).toBe(1);
    expect(worklet.port.pushedSamples).toBe(24_000);

    // Worklet plays 400 ms (9,600 samples), then user says a backchannel ("mm-hm" / "yeah" / "dạ" / "ừ").
    worklet.port.emitProgress(9_600);
    const flushesBeforeHold = worklet.port.flushCount;
    expect(isBackchannelOrNonSpeech("mm-hm", "en")).toBe(true);
    expect(isBackchannelOrNonSpeech("yeah", "en")).toBe(true);
    expect(isBackchannelOrNonSpeech("dạ", "vi")).toBe(true);
    expect(isBackchannelOrNonSpeech("ừ", "vi")).toBe(true);

    const holdRes = await player.pauseForHold();
    expect(holdRes.paused).toBe(true);
    expect(holdRes.playedMs).toBeGreaterThanOrEqual(400);
    expect(player.isPausedForHold).toBe(true);
    // Native worklet pause keeps AudioContext running without OS-level ctx.suspend() glitches.
    expect(worklet.port.pauseCount).toBe(1);
    expect(ctx.suspendCalls).toBe(0);
    expect(ctx.state).toBe("running");
    // Ring buffer MUST remain intact (zero new flushes) and active HTTP stream MUST NOT be cancelled.
    expect(worklet.port.flushCount).toBe(flushesBeforeHold);
    expect(controlled.cancelled).toBe(false);

    // While held, duck/unduck must not raise gain back to 1.
    player.unduck();
    expect(ctx.gainNode.gain.value).toBe(0);

    // Remaining tail of the same sentence arrives while paused and buffers cleanly in the ring.
    controlled.push(new Uint8Array(12_000 * 2));
    controlled.close();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(worklet.port.pushedSamples).toBe(36_000);
    expect(worklet.port.endCount).toBe(1);

    // Backchannel confirmed -> resumeFromHold() continues via native worklet resume with zero re-fetch!
    const resumed = await player.resumeFromHold();
    expect(resumed).toBe(true);
    expect(player.isPausedForHold).toBe(false);
    expect(worklet.port.resumeCount).toBe(1);
    expect(ctx.state).toBe("running");
    expect(ctx.gainNode.gain.value).toBe(1);
    expect(worklet.port.flushCount).toBe(flushesBeforeHold);

    // Worklet drains remaining buffered samples from the same single stream.
    worklet.port.emitEnded(36_000);
    const result = await playPromise;
    expect(result.aborted).toBe(false);
    expect(result.playedMs).toBe(1_500);
    expect(firstAudioCalled).toBe(1);

    await player.dispose();
  });

  it("flushes the frozen ring buffer and releases resources immediately (< 30 ms) on decisive interruption after hold", async () => {
    vi.stubGlobal("AudioContext", MockHoldAudioContext);
    vi.stubGlobal("AudioWorkletNode", MockHoldWorkletNode);

    const ctx = new MockHoldAudioContext(24_000);
    const player = await createPcmStreamPlayer({ audioContext: ctx as unknown as AudioContext });
    const worklet = lastMockWorkletNode!;
    const controlled = createControlledByteStream();

    const playPromise = player.playStream(controlled.stream);
    controlled.push(buildVerifiedWavHeader(24_000));
    controlled.push(new Uint8Array(24_000 * 2));
    await new Promise((resolve) => setTimeout(resolve, 10));

    worklet.port.emitProgress(7_200); // 300 ms
    const flushesBeforeHold = worklet.port.flushCount;
    const holdRes = await player.pauseForHold();
    expect(holdRes.paused).toBe(true);
    expect(worklet.port.flushCount).toBe(flushesBeforeHold);
    expect(worklet.port.pauseCount).toBe(1);
    expect(ctx.state).toBe("running");

    // User says a decisive interruption ("wait tell me about Hanoi") -> bargeInStop() flushes immediately.
    expect(isDecisiveInterruption("wait tell me about Hanoi", "en")).toBe(true);
    const t0 = performance.now();
    const stopRes = await player.bargeInStop();
    const elapsedMs = performance.now() - t0;

    expect(elapsedMs).toBeLessThan(30);
    expect(stopRes.playedMs).toBeGreaterThanOrEqual(300);
    expect(player.isPausedForHold).toBe(false);
    expect(worklet.port.flushCount).toBe(flushesBeforeHold + 1);
    expect(ctx.gainNode.gain.value).toBe(1);

    const playResult = await playPromise;
    expect(playResult.aborted).toBe(true);
    expect(controlled.cancelled).toBe(true);

    await player.dispose();
  });

  it("returns pausePcmInPlace=true in resolveBargeInState for active PCM playback and wires hold/resume/AEC in TalkRoom", () => {
    const lines = [makeLine("SPEAK", "First sentence in the river market."), makeLine("SPEAK", "Second line.")];
    const activePcm = resolveBargeInState({
      lines,
      mode: "pcm",
      playing: { index: 0, segment: 0, position: 0 },
      next: null,
      lastFinished: null,
      pcmPlayedMs: 420,
      audioState: null,
    });

    expect(activePcm).toEqual({
      kind: "hold",
      pauseAudioInPlace: false,
      pausePcmInPlace: true,
      heard: { lastFullLineIndex: null, cutLineIndex: 0 },
      unheard: [0, 1],
      resume: { position: 0, segment: 0, lastFinished: null },
    });

    // Breath-gap hold (playing === null) keeps fallback segment resume without pausePcmInPlace.
    const gapPcm = resolveBargeInState({
      lines,
      mode: "pcm",
      playing: null,
      next: { index: 0, segment: 1, position: 0 },
      lastFinished: null,
      pcmPlayedMs: 0,
      audioState: null,
    });
    expect(gapPcm.kind).toBe("hold");
    if (gapPcm.kind === "hold") {
      expect(gapPcm.pausePcmInPlace).toBeUndefined();
    }

    // Confirm TalkRoom wires pauseForHold(), resumeFromHold(), bargeInStop() on held stop, and shouldUseMediaStreamAec().
    const talkRoomSource = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    expect(talkRoomSource).toContain("useMediaStreamAec: shouldUseMediaStreamAec()");
    expect(talkRoomSource).toContain("pcm.pauseForHold()");
    expect(talkRoomSource).toContain("pcm.resumeFromHold()");
    expect(talkRoomSource).toContain("pcmPlayer.current?.isPausedForHold");
    expect(BARGE_IN_FADE_MS).toBeLessThan(30);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// 2. Mobile / Firefox MediaStream AEC routing helper & graph wiring
// ---------------------------------------------------------------------------------------------------------------------

describe("Wave 14A — shouldUseMediaStreamAec UA detection & output graph routing", () => {
  it("returns true for Android and Firefox UAs and false for desktop Chrome, Safari, Edge, iOS Safari, and SSR", () => {
    // Android browsers require <audio> routing for hardware AEC.
    expect(
      shouldUseMediaStreamAec(
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.6478.122 Mobile Safari/537.36",
      ),
    ).toBe(true);
    expect(
      shouldUseMediaStreamAec(
        "Mozilla/5.0 (Android 14; Mobile; rv:128.0) Gecko/128.0 Firefox/128.0",
      ),
    ).toBe(true);
    expect(
      shouldUseMediaStreamAec(
        "Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36",
      ),
    ).toBe(true);

    // Desktop Firefox (Gecko) requires <audio> routing for AEC.
    expect(
      shouldUseMediaStreamAec(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:128.0) Gecko/20100101 Firefox/128.0",
      ),
    ).toBe(true);
    expect(
      shouldUseMediaStreamAec(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:127.0) Gecko/20100101 Firefox/127.0",
      ),
    ).toBe(true);
    expect(
      shouldUseMediaStreamAec(
        "Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0",
      ),
    ).toBe(true);

    // Desktop Chrome, Edge, Safari, and iOS Safari use lowest-latency direct AudioWorklet -> destination.
    expect(
      shouldUseMediaStreamAec(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
      ),
    ).toBe(false);
    expect(
      shouldUseMediaStreamAec(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0",
      ),
    ).toBe(false);
    expect(
      shouldUseMediaStreamAec(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
      ),
    ).toBe(false);
    expect(
      shouldUseMediaStreamAec(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
      ),
    ).toBe(false);

    // Empty / SSR / non-browser fallback returns false safely.
    expect(shouldUseMediaStreamAec("")).toBe(false);
    expect(shouldUseMediaStreamAec()).toBe(false);
  });

  it("connects gainNode to MediaStreamAudioDestinationNode -> <audio> when useMediaStreamAec is true and ctx.destination when false", async () => {
    vi.stubGlobal("AudioContext", MockHoldAudioContext);
    vi.stubGlobal("AudioWorkletNode", MockHoldWorkletNode);

    const mockAudioEl = {
      autoplay: false,
      paused: true,
      srcObject: null as unknown,
      attrs: new Map<string, string>(),
      setAttribute(name: string, value: string) {
        this.attrs.set(name, value);
      },
      play: vi.fn(async () => {
        mockAudioEl.paused = false;
      }),
      pause: vi.fn(() => {
        mockAudioEl.paused = true;
      }),
    };
    vi.stubGlobal("document", {
      createElement: (tag: string) => {
        expect(tag).toBe("audio");
        return mockAudioEl;
      },
    });

    // Android/Firefox path: MediaStreamAudioDestinationNode -> <audio>
    const aecCtx = new MockHoldAudioContext(24_000);
    const aecPlayer = await createPcmStreamPlayer({
      audioContext: aecCtx as unknown as AudioContext,
      useMediaStreamAec: true,
    });
    expect(aecCtx.mediaDestCreated).toBe(1);
    expect(aecCtx.gainNode.connectedTargets).not.toContain(aecCtx.destination);
    expect(mockAudioEl.autoplay).toBe(true);
    expect(mockAudioEl.attrs.get("playsinline")).toBe("true");
    expect(mockAudioEl.srcObject).toBeTruthy();
    expect(mockAudioEl.play).toHaveBeenCalledTimes(1);
    await aecPlayer.dispose();

    // Desktop Chrome/Safari path: direct gainNode -> ctx.destination
    const directCtx = new MockHoldAudioContext(24_000);
    const directPlayer = await createPcmStreamPlayer({
      audioContext: directCtx as unknown as AudioContext,
      useMediaStreamAec: false,
    });
    expect(directCtx.mediaDestCreated).toBe(0);
    expect(directCtx.gainNode.connectedTargets).toContain(directCtx.destination);
    await directPlayer.dispose();
  });
});
