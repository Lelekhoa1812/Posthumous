/**
 * Wave 7B: End-to-end conversational voice-loop verification harness.
 *
 * Wires together the real production voice-loop modules (no stubbed state-machine, classifier,
 * prefetch, streaming WAV provenance, or telemetry logic):
 *   - `Endpointer` (`@/lib/talk/endpoint`)
 *   - `isBackchannelOrNonSpeech` + `isDecisiveInterruption` (`@/lib/talk/false-barge-in`)
 *   - `createTalkPrefetcher` (`@/lib/talk/prefetch`)
 *   - `PcmStreamPlayer` + RIFF `LIST/INFO` provenance verification (`@/lib/talk/stream-player`)
 *   - `ConversationMetricsTracker` (`@/lib/talk/conversation-metrics`)
 *
 * Only browser Web Audio primitives (`MockAudioContext`, `MockAudioWorkletNode`) and the
 * `MockPrefetchFetch` transport boundary are mocked here (Invariant 8: test-only, named as mocks).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ConversationMetricsTracker,
  FRAME_MS,
  createConversationMetricsTracker,
  type TurnTelemetryInput,
  type VoiceTransportMode,
} from "../../src/lib/talk/conversation-metrics";
import {
  BARGE_IN_DUCK_MS,
  BARGE_IN_GRACE_MS,
  BARGE_IN_MS,
  BARGE_IN_RMS_FLOOR,
  CANDIDATE_MS,
  ONSET_RMS_FLOOR,
  SPEECH_PROB,
  createEndpointer,
  type Endpointer,
  type EndpointOutput,
} from "../../src/lib/talk/endpoint";
import { isBackchannelOrNonSpeech, isDecisiveInterruption } from "../../src/lib/talk/false-barge-in";
import { createTalkPrefetcher, type PrefetchFetchLike } from "../../src/lib/talk/prefetch";
import {
  PCM_DEFAULT_SAMPLE_RATE,
  PcmStreamPlayerError,
  createPcmStreamPlayer,
  type PcmStreamPlayer,
  type StreamingWavHeader,
} from "../../src/lib/talk/stream-player";

const SESSION_ID = "00000000-0000-4000-8000-0000000007b1";
const PLACEHOLDER_SIZE = 0xffff_ffff;

// ---------------------------------------------------------------------------------------------------------------------
// Test-only RIFF/WAVE 24 kHz PCM stream builders (matching production `packages/voice/src/provenance.ts`)
// ---------------------------------------------------------------------------------------------------------------------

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

function makePcmToneBytes(sampleCount: number): Uint8Array {
  const bytes = new Uint8Array(sampleCount * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < sampleCount; i += 1) {
    const sample = Math.round(Math.sin((2 * Math.PI * 220 * i) / PCM_DEFAULT_SAMPLE_RATE) * 12_000);
    view.setInt16(i * 2, sample, true);
  }
  return bytes;
}

function buildTestStreamingWav(
  opts: {
    sampleRate?: number;
    includeInfo?: boolean;
    icmt?: string;
    isft?: string;
    sampleCount?: number;
  } = {},
): Uint8Array {
  const sampleRate = opts.sampleRate ?? PCM_DEFAULT_SAMPLE_RATE;
  const channels = 1;
  const bitsPerSample = 16;
  const blockAlign = channels * (bitsPerSample / 8);
  const byteRate = sampleRate * blockAlign;
  const payload = makePcmToneBytes(opts.sampleCount ?? 4_800); // 200 ms at 24 kHz

  const chunks: Uint8Array[] = [
    concatBytes([
      ascii("fmt "),
      u32le(16),
      u16le(1),
      u16le(channels),
      u32le(sampleRate),
      u32le(byteRate),
      u16le(blockAlign),
      u16le(bitsPerSample),
    ]),
  ];

  if (opts.includeInfo !== false) {
    const icmt = opts.icmt ?? "AI_REPRESENTATION: AI-generated synthetic voice (AI_GENERATED)";
    const isft = opts.isft ?? "posthumous-tts/fish_audio/s3-pro-free";
    const listBody = concatBytes([
      ascii("INFO"),
      ...(icmt.length > 0 ? [infoSubChunk("ICMT", icmt)] : []),
      ...(isft.length > 0 ? [infoSubChunk("ISFT", isft)] : []),
    ]);
    const listPad = listBody.byteLength % 2 === 1 ? new Uint8Array([0]) : new Uint8Array(0);
    chunks.push(concatBytes([ascii("LIST"), u32le(listBody.byteLength), listBody, listPad]));
  }

  chunks.push(concatBytes([ascii("data"), u32le(PLACEHOLDER_SIZE), payload]));
  const body = concatBytes(chunks);
  return concatBytes([ascii("RIFF"), u32le(PLACEHOLDER_SIZE), ascii("WAVE"), body]);
}

function streamFromBytes(bytes: Uint8Array, chunkSize = 511): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (let offset = 0; offset < bytes.byteLength; offset += chunkSize) {
        controller.enqueue(bytes.subarray(offset, Math.min(bytes.byteLength, offset + chunkSize)));
      }
      controller.close();
    },
  });
}

function createControlledByteStream(): {
  stream: ReadableStream<Uint8Array>;
  push: (chunk: Uint8Array) => void;
  close: () => void;
} {
  let streamController: ReadableStreamDefaultController<Uint8Array> | null = null;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      streamController = controller;
    },
  });
  return {
    stream,
    push(chunk: Uint8Array) {
      streamController?.enqueue(chunk);
    },
    close() {
      streamController?.close();
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Explicitly named Web Audio mocks for Node unit execution (Invariant 8: test-only)
// ---------------------------------------------------------------------------------------------------------------------

type GainOp =
  | { type: "setValue"; value: number; time: number }
  | { type: "setTarget"; target: number; time: number; timeConstant: number }
  | { type: "linearRamp"; value: number; endTime: number }
  | { type: "cancel"; time: number };

class MockAudioParam {
  value = 1;
  readonly ops: GainOp[] = [];

  setValueAtTime(value: number, startTime: number): this {
    this.value = value;
    this.ops.push({ type: "setValue", value, time: startTime });
    return this;
  }

  setTargetAtTime(target: number, startTime: number, timeConstant: number): this {
    this.value = target;
    this.ops.push({ type: "setTarget", target, time: startTime, timeConstant });
    return this;
  }

  linearRampToValueAtTime(value: number, endTime: number): this {
    this.value = value;
    this.ops.push({ type: "linearRamp", value, endTime });
    return this;
  }

  cancelScheduledValues(cancelTime: number): this {
    this.ops.push({ type: "cancel", time: cancelTime });
    return this;
  }
}

class MockGainNode {
  readonly gain = new MockAudioParam();
  connectedTo: unknown[] = [];

  connect(dest: unknown): unknown {
    this.connectedTo.push(dest);
    return dest;
  }

  disconnect(): void {
    this.connectedTo = [];
  }
}

type WorkletOutboundMessage =
  | { type: "push"; samples: Float32Array }
  | { type: "end" }
  | { type: "flush" }
  | { type: "dispose" };

class MockWorkletPort {
  onmessage: ((event: MessageEvent) => void) | null = null;
  pushedSamples = 0;
  pushCount = 0;
  flushCount = 0;
  endCount = 0;
  disposed = false;
  autoDrainOnEnd = true;

  postMessage(message: WorkletOutboundMessage): void {
    if (message.type === "push") {
      this.pushCount += 1;
      this.pushedSamples += message.samples.length;
      this.onmessage?.({
        data: {
          type: "progress",
          playedSamples: Math.floor(this.pushedSamples / 2),
          bufferedSamples: Math.ceil(this.pushedSamples / 2),
          underrunCount: 0,
        },
      } as MessageEvent);
    } else if (message.type === "end") {
      this.endCount += 1;
      if (this.autoDrainOnEnd) {
        queueMicrotask(() => {
          this.onmessage?.({
            data: { type: "ended", playedSamples: this.pushedSamples, underrunCount: 0 },
          } as MessageEvent);
        });
      }
    } else if (message.type === "flush") {
      this.flushCount += 1;
      this.onmessage?.({
        data: { type: "flushed", playedSamples: Math.floor(this.pushedSamples / 2) },
      } as MessageEvent);
    } else if (message.type === "dispose") {
      this.disposed = true;
    }
  }
}

class MockAudioWorkletNode {
  static latest: MockAudioWorkletNode | null = null;
  readonly port = new MockWorkletPort();
  connectedTo: unknown[] = [];

  constructor() {
    MockAudioWorkletNode.latest = this;
  }

  get pushCount(): number {
    return this.port.pushCount;
  }

  get pushedSamples(): number {
    return this.port.pushedSamples;
  }

  get flushCount(): number {
    return this.port.flushCount;
  }

  connect(dest: unknown): unknown {
    this.connectedTo.push(dest);
    return dest;
  }

  disconnect(): void {
    this.connectedTo = [];
  }
}

class MockAudioContext {
  readonly sampleRate: number;
  currentTime = 0;
  state: AudioContextState = "running";
  readonly destination = { kind: "mock-destination" };
  readonly audioWorklet = {
    addedModules: [] as string[],
    addModule: async (url: string) => {
      this.audioWorklet.addedModules.push(url);
    },
  };
  latestGain: MockGainNode | null = null;

  constructor(options?: AudioContextOptions) {
    this.sampleRate = options?.sampleRate ?? PCM_DEFAULT_SAMPLE_RATE;
  }

  createGain(): MockGainNode {
    const gain = new MockGainNode();
    this.latestGain = gain;
    return gain;
  }

  async resume(): Promise<void> {
    this.state = "running";
  }

  async close(): Promise<void> {
    this.state = "closed";
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Frame-stepping and voice-loop coordination helpers (driving the real production modules)
// ---------------------------------------------------------------------------------------------------------------------

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function stepFrames(
  endpointer: Endpointer,
  startMs: number,
  durationMs: number,
  speechProb: number,
  rms: number,
  onOutput?: (output: EndpointOutput) => void,
  onSuppressedFrame?: (tMs: number, speechProb: number, rms: number) => void,
): { nextMs: number; outputs: EndpointOutput[] } {
  const count = Math.ceil(durationMs / FRAME_MS);
  const outputs: EndpointOutput[] = [];
  let tMs = startMs;
  for (let i = 0; i < count; i += 1) {
    const produced = endpointer.push({ type: "frame", tMs, speechProb, rms });
    if (produced.length === 0 && speechProb >= SPEECH_PROB) {
      onSuppressedFrame?.(tMs, speechProb, rms);
    }
    for (const out of produced) {
      outputs.push(out);
      onOutput?.(out);
    }
    tMs += FRAME_MS;
  }
  return { nextMs: tMs, outputs };
}

type PrefetchCallRecord = {
  url: string;
  text: string;
  locale: "en" | "vi";
  signal: AbortSignal;
};

function createMockPrefetchTransport(opts: { keepPending?: boolean } = {}): {
  fetchImpl: PrefetchFetchLike;
  calls: PrefetchCallRecord[];
} {
  const calls: PrefetchCallRecord[] = [];
  const fetchImpl: PrefetchFetchLike = (url, init) => {
    const parsed = JSON.parse(init.body) as { text: string; locale: "en" | "vi" };
    calls.push({ url, text: parsed.text, locale: parsed.locale, signal: init.signal });
    if (opts.keepPending) {
      return new Promise(() => {
        // Stays in-flight until aborted by a newer partial or turn submission.
      });
    }
    return Promise.resolve({ ok: true, status: 200 });
  };
  return { fetchImpl, calls };
}

// ---------------------------------------------------------------------------------------------------------------------
// End-to-end conversational voice-loop test suite
// ---------------------------------------------------------------------------------------------------------------------

describe("Wave 7B: conversational voice-loop end-to-end harness", () => {
  let mockCtx: MockAudioContext;
  let player: PcmStreamPlayer;

  beforeEach(async () => {
    MockAudioWorkletNode.latest = null;
    vi.stubGlobal("AudioContext", MockAudioContext);
    vi.stubGlobal("AudioWorkletNode", MockAudioWorkletNode);
    mockCtx = new MockAudioContext({ sampleRate: PCM_DEFAULT_SAMPLE_RATE });
    player = await createPcmStreamPlayer({ audioContext: mockCtx as unknown as AudioContext });
  });

  afterEach(async () => {
    await player.dispose();
    vi.unstubAllGlobals();
  });

  it("1. Natural EN & VI multi-turn flow: 400 ms endCandidate -> single POST /prefetch -> Smart Turn complete -> stale prefetch abort -> verified 24 kHz PCM playback -> TTFA telemetry", async () => {
    const endpointer = createEndpointer();
    const { fetchImpl: mockPrefetchFetch, calls: prefetchCalls } = createMockPrefetchTransport({ keepPending: true });
    const prefetcher = createTalkPrefetcher({ fetchImpl: mockPrefetchFetch });
    const metrics = createConversationMetricsTracker();

    const turns: Array<{ locale: "en" | "vi"; question: string; sttLagMs: number; sseLagMs: number; audioLagMs: number }> = [
      {
        locale: "en",
        question: "Can you tell me about the Sunday market in 1968?",
        sttLagMs: 110,
        sseLagMs: 165,
        audioLagMs: 95,
      },
      {
        locale: "vi",
        question: "Bà kể cho con nghe về chợ Chủ Nhật năm 1968 được không?",
        sttLagMs: 125,
        sseLagMs: 180,
        audioLagMs: 105,
      },
    ];

    let clockMs = 0;

    for (let i = 0; i < turns.length; i += 1) {
      const turn = turns[i]!;
      let candidateFired = 0;
      let turnEnded: Extract<EndpointOutput, { type: "turnEnded" }> | null = null;

      // User speaks the full question cleanly above ONSET_RMS_FLOOR.
      const spoke = stepFrames(endpointer, clockMs, 1_400, 0.95, 0.08);
      clockMs = spoke.nextMs;
      expect(spoke.outputs.some((o) => o.type === "speechStart")).toBe(true);

      // Trailing silence reaches CANDIDATE_MS (400 ms) -> fires exactly one POST /prefetch.
      const paused = stepFrames(endpointer, clockMs, CANDIDATE_MS + FRAME_MS, 0.05, 0.001, (out) => {
        if (out.type === "endCandidate") {
          candidateFired += 1;
          const dispatched = prefetcher.trigger({ sessionId: SESSION_ID, text: turn.question, locale: turn.locale });
          expect(dispatched).toBe(true);
          metrics.recordPrefetchDispatch();
        }
      });
      clockMs = paused.nextMs;
      await flushMicrotasks();

      expect(candidateFired).toBe(1);
      expect(prefetchCalls).toHaveLength(i + 1);
      expect(prefetchCalls[i]?.url).toBe(`/api/v1/talk/${SESSION_ID}/prefetch`);
      expect(prefetchCalls[i]?.locale).toBe(turn.locale);
      expect(prefetcher.isInFlight()).toBe(true);
      expect(prefetchCalls[i]?.signal.aborted).toBe(false);

      // Smart Turn answers `complete` 220 ms after endCandidate -> closes turn immediately.
      clockMs += 220;
      const verdictOutputs = endpointer.push({ type: "turnVerdict", tMs: clockMs, complete: true });
      const ended = verdictOutputs.find((o): o is Extract<EndpointOutput, { type: "turnEnded" }> => o.type === "turnEnded");
      expect(ended).toBeDefined();
      expect(ended?.reason).toBe("model");
      turnEnded = ended!;

      // Submitting the turn aborts any still-in-flight stale prefetch and resets utterance deduplication.
      if (prefetcher.isInFlight()) {
        metrics.recordPrefetchAbort();
      }
      prefetcher.reset();
      expect(prefetchCalls[i]?.signal.aborted).toBe(true);
      expect(prefetcher.isInFlight()).toBe(false);

      // Record end-to-end turn TTFA stages in ConversationMetricsTracker.
      const speechEndMs = turnEnded.endMs;
      const turnIndex = metrics.beginTurn({
        locale: turn.locale,
        speechEndMs,
        endReason: turnEnded.reason,
      });
      const sttCommitMs = turnEnded.tMs + turn.sttLagMs;
      const firstLineSseMs = sttCommitMs + turn.sseLagMs;
      const firstAudioMs = firstLineSseMs + turn.audioLagMs;

      metrics.markSttCommit(turnIndex, sttCommitMs);
      metrics.markFirstLineSse(turnIndex, firstLineSseMs);
      metrics.markPrefetch(turnIndex, { hit: true });

      // Stream verified 24 kHz PCM with RIFF LIST/INFO AI provenance header through real PcmStreamPlayer.
      let observedHeader: StreamingWavHeader | null = null;
      let firstAudioCallbacks = 0;
      const wavBytes = buildTestStreamingWav({ sampleRate: PCM_DEFAULT_SAMPLE_RATE, sampleCount: 4_800 });

      endpointer.push({ type: "agentSpeakingStart", tMs: firstAudioMs, positionMs: 0 });
      const playResult = await player.playStream(streamFromBytes(wavBytes, 409), {
        onHeader: (header) => {
          observedHeader = header;
        },
        onFirstAudio: () => {
          firstAudioCallbacks += 1;
          metrics.markFirstAudio(turnIndex, firstAudioMs, {
            transport: "pcm_stream",
            provenanceVerified: true,
          });
        },
      });
      clockMs = firstAudioMs + playResult.durationMs;
      endpointer.push({ type: "agentSpeakingStop", tMs: clockMs });

      expect(observedHeader).not.toBeNull();
      expect(observedHeader!.sampleRate).toBe(24_000);
      expect(observedHeader!.provenance.icmt).toContain("AI_REPRESENTATION");
      expect(observedHeader!.provenance.icmt).toContain("AI_GENERATED");
      expect(observedHeader!.provenance.isft).toBe("posthumous-tts/fish_audio/s3-pro-free");
      expect(firstAudioCallbacks).toBe(1);
      expect(playResult.aborted).toBe(false);
      expect(playResult.durationMs).toBe(200);

      clockMs += 200;
    }

    const snap = metrics.snapshot();
    expect(snap.turnCount).toBe(2);
    expect(snap.turns).toHaveLength(2);
    expect(snap.turns[0]?.locale).toBe("en");
    expect(snap.turns[1]?.locale).toBe("vi");
    expect(snap.ttfa.speechEndToSttCommit.n).toBe(2);
    expect(snap.ttfa.sttCommitToFirstLineSse.n).toBe(2);
    expect(snap.ttfa.firstLineSseToFirstAudio.n).toBe(2);
    expect(snap.ttfa.endToEnd.n).toBe(2);
    expect(snap.ttfa.endToEnd.p50Ms).toBeGreaterThan(0);
    expect(snap.prefetch.dispatchedCount).toBe(2);
    expect(snap.prefetch.hitCount).toBe(2);
    expect(snap.prefetch.abortedCount).toBe(2);
    expect(snap.prefetch.hitRate).toBe(1);
    expect(snap.transport).toEqual({ pcm_stream: 2, blob_fallback: 0, ws_live: 0 });
    expect(snap.provenance).toEqual({ verifiedCount: 2, rejectedCount: 0 });

    // Invariant 7: zero transcript leakage in serialised telemetry.
    const serialised = JSON.stringify(snap);
    for (const turn of turns) {
      expect(serialised).not.toContain(turn.question);
      expect(serialised).not.toContain("Sunday market");
      expect(serialised).not.toContain("chợ Chủ Nhật");
    }
  });

  it("2. Reminiscing hesitation pauses (1.8 s & 2.4 s): Smart Turn incomplete holds turn open with zero premature cutoff and fires second prefetch only when text changes", async () => {
    const cases: Array<{
      locale: "en" | "vi";
      pauseMs: number;
      part1: string;
      part1Punctuated: string;
      part2: string;
    }> = [
      {
        locale: "en",
        pauseMs: 1_800,
        part1: "I remember walking past the old bridge",
        part1Punctuated: "  i remember walking past the old bridge... ",
        part2: "I remember walking past the old bridge with grandfather every Sunday",
      },
      {
        locale: "vi",
        pauseMs: 2_400,
        part1: "Con nhớ hồi đó ông ngoại hay ra bến sông",
        part1Punctuated: "con nhớ hồi đó ông ngoại hay ra bến sông...",
        part2: "Con nhớ hồi đó ông ngoại hay ra bến sông mỗi sáng Chủ Nhật",
      },
    ];

    for (const testCase of cases) {
      const endpointer = createEndpointer();
      const { fetchImpl: mockPrefetchFetch, calls: prefetchCalls } = createMockPrefetchTransport({ keepPending: true });
      const prefetcher = createTalkPrefetcher({ fetchImpl: mockPrefetchFetch });
      const outputs: EndpointOutput[] = [];
      let tMs = 0;

      // Part 1 of reminiscing utterance.
      const firstSpeech = stepFrames(endpointer, tMs, 1_600, 0.95, 0.08);
      tMs = firstSpeech.nextMs;
      outputs.push(...firstSpeech.outputs);

      // Pause 1: 400 ms -> endCandidate fires -> first POST /prefetch dispatched.
      let pendingVerdictAt: number | null = null;
      const pauseLead = stepFrames(endpointer, tMs, CANDIDATE_MS + FRAME_MS, 0.05, 0.001, (out) => {
        outputs.push(out);
        if (out.type === "endCandidate") {
          expect(prefetcher.trigger({ sessionId: SESSION_ID, text: testCase.part1, locale: testCase.locale })).toBe(true);
          pendingVerdictAt = out.tMs + 240;
        }
      });
      tMs = pauseLead.nextMs;
      await flushMicrotasks();
      expect(prefetchCalls).toHaveLength(1);

      // Remaining pause up to 1.8 s or 2.4 s: Smart Turn answers `incomplete`, holding the turn open.
      const remainingPauseMs = testCase.pauseMs - (CANDIDATE_MS + FRAME_MS);
      const pauseEndMs = tMs + remainingPauseMs;
      while (tMs < pauseEndMs) {
        if (pendingVerdictAt !== null && pendingVerdictAt <= tMs) {
          outputs.push(...endpointer.push({ type: "turnVerdict", tMs: pendingVerdictAt, complete: false }));
          pendingVerdictAt = null;
        }
        outputs.push(...endpointer.push({ type: "frame", tMs, speechProb: 0.05, rms: 0.001 }));
        tMs += FRAME_MS;
      }

      // Zero premature cutoffs during the 1.8 s / 2.4 s reminiscing pause.
      expect(outputs.filter((o) => o.type === "turnEnded")).toHaveLength(0);

      // Speaker makes a brief breath/filler without changing normalised text -> pause again -> NO duplicate prefetch!
      const unchangedSpeech = stepFrames(endpointer, tMs, 128, 0.95, 0.07);
      tMs = unchangedSpeech.nextMs;
      outputs.push(...unchangedSpeech.outputs);

      const unchangedPause = stepFrames(endpointer, tMs, CANDIDATE_MS + FRAME_MS, 0.05, 0.001, (out) => {
        outputs.push(out);
        if (out.type === "endCandidate") {
          // Identical normalised text (only whitespace/case/punctuation differs) must be deduplicated.
          expect(
            prefetcher.trigger({ sessionId: SESSION_ID, text: testCase.part1Punctuated, locale: testCase.locale }),
          ).toBe(false);
          outputs.push(...endpointer.push({ type: "turnVerdict", tMs: out.tMs + 160, complete: false }));
        }
      });
      tMs = unchangedPause.nextMs;
      await flushMicrotasks();
      expect(prefetchCalls).toHaveLength(1);
      expect(outputs.filter((o) => o.type === "turnEnded")).toHaveLength(0);

      // Speaker resumes with new words -> pauses -> second POST /prefetch fires and aborts the first!
      const resumed = stepFrames(endpointer, tMs, 1_400, 0.95, 0.08);
      tMs = resumed.nextMs;
      outputs.push(...resumed.outputs);

      const finalPause = stepFrames(endpointer, tMs, CANDIDATE_MS + FRAME_MS, 0.05, 0.001, (out) => {
        outputs.push(out);
        if (out.type === "endCandidate") {
          expect(prefetcher.trigger({ sessionId: SESSION_ID, text: testCase.part2, locale: testCase.locale })).toBe(true);
        }
      });
      tMs = finalPause.nextMs;
      await flushMicrotasks();

      expect(prefetchCalls).toHaveLength(2);
      expect(prefetchCalls[0]?.signal.aborted).toBe(true);
      expect(prefetchCalls[1]?.signal.aborted).toBe(false);

      // Smart Turn answers `complete` -> single clean turnEnded after the entire reminiscing utterance.
      const finalOut = endpointer.push({ type: "turnVerdict", tMs: tMs + 200, complete: true });
      outputs.push(...finalOut);

      const endedTurns = outputs.filter((o) => o.type === "turnEnded");
      expect(endedTurns).toHaveLength(1);
      expect(endedTurns[0]?.reason).toBe("model");
      prefetcher.reset();
    }
  });

  it("3. Mid-playback backchannels (EN & VI): soft duck then clean resume without dropping audio or counting as interruption", async () => {
    const backchannels: Array<{ locale: "en" | "vi"; phrase: string }> = [
      { locale: "en", phrase: "yeah" },
      { locale: "en", phrase: "mm-hm" },
      { locale: "en", phrase: "uh-huh" },
      { locale: "vi", phrase: "ừ" },
      { locale: "vi", phrase: "dạ" },
      { locale: "vi", phrase: "vâng" },
    ];

    const endpointer = createEndpointer();
    const metrics = createConversationMetricsTracker();
    const worklet = MockAudioWorkletNode.latest!;
    const gain = mockCtx.latestGain!;

    // Start an actively streaming 24 kHz PCM reply that stays open while the listener backchannels.
    const controlled = createControlledByteStream();
    const fullWav = buildTestStreamingWav({ sampleRate: PCM_DEFAULT_SAMPLE_RATE, sampleCount: 9_600 });
    const headerAndFirstHalf = fullWav.subarray(0, Math.floor(fullWav.byteLength / 2));
    const secondHalf = fullWav.subarray(Math.floor(fullWav.byteLength / 2));

    const playPromise = player.playStream(controlled.stream);
    controlled.push(headerAndFirstHalf);
    await flushMicrotasks();
    expect(worklet.pushCount).toBeGreaterThan(0);

    // Memorial voice is playing; advance past BARGE_IN_GRACE_MS (1000 ms).
    let tMs = 0;
    endpointer.push({ type: "agentSpeakingStart", tMs: 0, positionMs: 0 });
    tMs = stepFrames(endpointer, tMs, BARGE_IN_GRACE_MS + 128, 0.05, 0.001).nextMs;

    const flushesBefore = worklet.flushCount;

    for (let i = 0; i < backchannels.length; i += 1) {
      const { locale, phrase } = backchannels[i]!;

      // Classifier guarantees every EN/VI backchannel is recognised and never treated as a decisive interruption.
      expect(isBackchannelOrNonSpeech(phrase, locale)).toBe(true);
      expect(isDecisiveInterruption(phrase, locale)).toBe(false);

      if (i % 2 === 0) {
        // Acoustic short backchannel (~320 ms: crosses BARGE_IN_DUCK_MS 250 ms, finishes before BARGE_IN_MS 500 ms).
        const voiced = stepFrames(endpointer, tMs, BARGE_IN_DUCK_MS + 2 * FRAME_MS, 0.95, 0.06, (out) => {
          if (out.type === "bargeInDuck") {
            player.duck(0.15);
            metrics.recordBackchannelHold();
          }
        });
        tMs = voiced.nextMs;
        expect(voiced.outputs.some((o) => o.type === "bargeInDuck")).toBe(true);
        expect(voiced.outputs.some((o) => o.type === "bargeIn")).toBe(false);
        expect(gain.gain.value).toBeCloseTo(0.15, 5);

        // Two silence frames clear the tentative duck (tolerating BARGE_IN_GAP_FRAMES = 1).
        const cleared = stepFrames(endpointer, tMs, 3 * FRAME_MS, 0.05, 0.001, (out) => {
          if (out.type === "bargeInCleared") {
            player.unduck();
            metrics.recordBackchannelResume();
            metrics.recordFalseBargeInSuppressed();
          }
        });
        tMs = cleared.nextMs;
        expect(cleared.outputs.some((o) => o.type === "bargeInCleared")).toBe(true);
        expect(gain.gain.value).toBe(1);
      } else {
        // Slightly longer held backchannel (>= BARGE_IN_MS) resolved by transcript classifier as backchannel -> resume.
        let heldForTranscript = false;
        const voiced = stepFrames(endpointer, tMs, BARGE_IN_MS + 2 * FRAME_MS, 0.95, 0.06, (out) => {
          if (out.type === "bargeInDuck") {
            player.duck(0.15);
            metrics.recordBackchannelHold();
          }
          if (out.type === "bargeIn") {
            heldForTranscript = true;
          }
        });
        tMs = voiced.nextMs;
        expect(heldForTranscript).toBe(true);

        // Partial & final transcript classify as pure backchannel -> unduck and resume without stopping audio!
        if (!isDecisiveInterruption(phrase, locale) && isBackchannelOrNonSpeech(phrase, locale)) {
          player.unduck();
          metrics.recordBackchannelResume();
          metrics.recordFalseBargeInSuppressed();
        }
        expect(gain.gain.value).toBe(1);

        // Close out the short backchannel turn so the endpointer returns cleanly to idle.
        tMs = stepFrames(endpointer, tMs, 3_000, 0.05, 0.001).nextMs;
        expect(endpointer.current === "idle" || endpointer.current === "ended").toBe(true);
      }
    }

    // Deliver the rest of the reply stream and verify zero audio was flushed or dropped.
    controlled.push(secondHalf);
    controlled.close();
    const result = await playPromise;
    endpointer.push({ type: "agentSpeakingStop", tMs });

    expect(result.aborted).toBe(false);
    expect(result.durationMs).toBe(400);
    expect(worklet.flushCount).toBe(flushesBefore);

    const snap = metrics.snapshot();
    expect(snap.bargeIn.decisiveCount).toBe(0);
    expect(snap.bargeIn.backchannelHoldCount).toBe(backchannels.length);
    expect(snap.bargeIn.backchannelResumeCount).toBe(backchannels.length);
    expect(snap.bargeIn.falseBargeInSuppressedCount).toBe(backchannels.length);
  });

  it("4. Decisive barge-in (EN & VI): immediate stopImmediate(), stop latency recorded, and next turn begins cleanly", async () => {
    const interruptions: Array<{ locale: "en" | "vi"; partial: string; fullQuestion: string }> = [
      { locale: "en", partial: "wait", fullQuestion: "Wait, which year was that?" },
      { locale: "en", partial: "stop", fullQuestion: "Stop for a second, tell me about the house." },
      { locale: "en", partial: "hold on", fullQuestion: "Hold on, who else was there?" },
      {
        locale: "en",
        partial: "Tell me more about the harbour",
        fullQuestion: "Tell me more about the harbour in Sydney.",
      },
      { locale: "vi", partial: "dừng lại", fullQuestion: "Dừng lại một chút, năm đó là năm nào?" },
      { locale: "vi", partial: "khoan đã", fullQuestion: "Khoan đã, lúc đó ông ở đâu?" },
      {
        locale: "vi",
        partial: "Ông ngoại chuyển vào Sài Gòn năm nào",
        fullQuestion: "Ông ngoại chuyển vào Sài Gòn năm nào vậy?",
      },
    ];

    const endpointer = createEndpointer();
    const metrics = createConversationMetricsTracker();
    const worklet = MockAudioWorkletNode.latest!;
    let tMs = 0;

    for (const item of interruptions) {
      // Begin live streaming PCM playback for the memorial's current answer.
      const controlled = createControlledByteStream();
      const wav = buildTestStreamingWav({ sampleRate: PCM_DEFAULT_SAMPLE_RATE, sampleCount: 9_600 });
      const activePlayback = player.playStream(controlled.stream);
      controlled.push(wav.subarray(0, 2_048));
      await flushMicrotasks();

      const flushesBefore = worklet.flushCount;
      endpointer.push({ type: "agentSpeakingStart", tMs, positionMs: 0 });
      tMs = stepFrames(endpointer, tMs, BARGE_IN_GRACE_MS + 128, 0.05, 0.001).nextMs;

      // User interrupts loudly over the memorial voice for >= BARGE_IN_MS (500 ms).
      let bargeInEvent: Extract<EndpointOutput, { type: "bargeIn" }> | null = null;
      const interruptStep = stepFrames(endpointer, tMs, BARGE_IN_MS + 2 * FRAME_MS, 0.95, 0.09, (out) => {
        if (out.type === "bargeInDuck") {
          player.duck(0.15);
        }
        if (out.type === "bargeIn") {
          bargeInEvent = out;
        }
      });
      tMs = interruptStep.nextMs;
      expect(bargeInEvent).not.toBeNull();

      // Decisive partial transcript triggers immediate stopImmediate() and records stop latency.
      expect(isDecisiveInterruption(item.partial, item.locale)).toBe(true);
      expect(isBackchannelOrNonSpeech(item.partial, item.locale)).toBe(false);

      const stopStartedAt = performance.now();
      player.stopImmediate();
      // Mirrors aborting `pcmFetchAbort` in TalkRoom, which closes the underlying HTTP response body stream.
      controlled.close();
      const stoppedResult = await activePlayback;
      const bargeInStopMs = Math.max(0, performance.now() - stopStartedAt);

      metrics.recordDecisiveBargeIn(bargeInStopMs);
      endpointer.push({ type: "agentSpeakingStop", tMs });

      expect(stoppedResult.aborted).toBe(true);
      expect(worklet.flushCount).toBe(flushesBefore + 1);

      // Interrupting utterance completes cleanly into a new user turn.
      tMs = stepFrames(endpointer, tMs, CANDIDATE_MS + FRAME_MS, 0.05, 0.001).nextMs;
      const verdictOut = endpointer.push({ type: "turnVerdict", tMs: tMs + 150, complete: true });
      const nextTurnEnded = verdictOut.find(
        (o): o is Extract<EndpointOutput, { type: "turnEnded" }> => o.type === "turnEnded",
      );
      expect(nextTurnEnded).toBeDefined();

      // Next memorial answer streams cleanly after the barge-in flush.
      const followUpWav = buildTestStreamingWav({ sampleRate: PCM_DEFAULT_SAMPLE_RATE, sampleCount: 2_400 });
      const followUp = await player.playStream(streamFromBytes(followUpWav, 512));
      expect(followUp.aborted).toBe(false);
      expect(followUp.durationMs).toBe(100);

      metrics.recordTurn({
        locale: item.locale,
        speechEndMs: nextTurnEnded!.endMs,
        sttCommitMs: nextTurnEnded!.tMs + 90,
        firstLineSseMs: nextTurnEnded!.tMs + 220,
        firstAudioMs: nextTurnEnded!.tMs + 310,
        transport: "pcm_stream",
        endReason: nextTurnEnded!.reason,
        provenanceVerified: true,
      });

      tMs += 500;
    }

    const snap = metrics.snapshot();
    expect(snap.bargeIn.decisiveCount).toBe(interruptions.length);
    expect(snap.bargeIn.stopLatency.n).toBe(interruptions.length);
    expect(snap.bargeIn.stopLatency.maxMs).not.toBeNull();
    expect(snap.bargeIn.stopLatency.maxMs!).toBeLessThan(100);
    expect(snap.turnCount).toBe(interruptions.length);
  });

  it("5. Acoustic noise & echo resilience: ambient hum below ONSET_RMS_FLOOR and post-playback echo-grace burst cause zero false barge-ins or spurious turns", async () => {
    const endpointer = createEndpointer();
    const metrics = createConversationMetricsTracker();
    const worklet = MockAudioWorkletNode.latest!;

    // Part A: Idle ambient hum below ONSET_RMS_FLOOR (0.004) for 2 s even with high VAD probability.
    let tMs = 0;
    const ambient = stepFrames(
      endpointer,
      tMs,
      2_000,
      0.92,
      ONSET_RMS_FLOOR * 0.5,
      undefined,
      () => {
        metrics.recordAmbientNoiseSuppressed();
      },
    );
    tMs = ambient.nextMs;

    expect(ambient.outputs).toHaveLength(0);
    expect(endpointer.current).toBe("idle");

    // Part B: Active playback begins -> loud echo burst inside BARGE_IN_GRACE_MS (1000 ms),
    // followed by residual echo below BARGE_IN_RMS_FLOOR (0.008) after the grace window.
    const controlled = createControlledByteStream();
    const wav = buildTestStreamingWav({ sampleRate: PCM_DEFAULT_SAMPLE_RATE, sampleCount: 4_800 });
    const playPromise = player.playStream(controlled.stream);
    controlled.push(wav.subarray(0, 1_500));
    await flushMicrotasks();
    const flushesBefore = worklet.flushCount;

    const agentStartMs = tMs;
    endpointer.push({ type: "agentSpeakingStart", tMs: agentStartMs, positionMs: 0 });

    // Echo burst during BARGE_IN_GRACE_MS (stops at +832 ms, well inside the 1000 ms grace window).
    const graceBurst = stepFrames(
      endpointer,
      tMs + 64,
      768,
      0.96,
      0.06,
      undefined,
      (frameMs) => {
        if (frameMs < agentStartMs + BARGE_IN_GRACE_MS) {
          metrics.recordEchoGraceSuppressed();
        }
      },
    );
    tMs = graceBurst.nextMs;
    expect(graceBurst.outputs).toHaveLength(0);

    // Silence out the remainder of the grace window.
    tMs = stepFrames(endpointer, tMs, 320, 0.05, 0.001).nextMs;

    // Residual acoustic echo after grace window, below BARGE_IN_RMS_FLOOR (0.008).
    const residualEcho = stepFrames(
      endpointer,
      tMs,
      1_200,
      0.95,
      BARGE_IN_RMS_FLOOR * 0.6,
      undefined,
      () => {
        metrics.recordFalseBargeInSuppressed();
      },
    );
    tMs = residualEcho.nextMs;
    expect(residualEcho.outputs).toHaveLength(0);

    // Finish playback cleanly with zero interruptions or flushes.
    controlled.push(wav.subarray(1_500));
    controlled.close();
    const playResult = await playPromise;
    endpointer.push({ type: "agentSpeakingStop", tMs });

    expect(playResult.aborted).toBe(false);
    expect(worklet.flushCount).toBe(flushesBefore);
    expect(endpointer.current).toBe("idle");

    const snap = metrics.snapshot();
    expect(snap.turnCount).toBe(0);
    expect(snap.bargeIn.decisiveCount).toBe(0);
    expect(snap.bargeIn.ambientNoiseSuppressedCount).toBeGreaterThan(0);
    expect(snap.bargeIn.echoGraceSuppressedCount).toBeGreaterThan(0);
    expect(snap.bargeIn.falseBargeInSuppressedCount).toBeGreaterThan(0);
  });

  it("6. Provenance fail-closed invariant (ADR 0007): PCM streams missing verified RIFF LIST/INFO AI provenance are rejected before any audio frame reaches the speaker", async () => {
    const metrics = createConversationMetricsTracker();
    const worklet = MockAudioWorkletNode.latest!;

    const unlabelledStreams: Array<{ label: string; wav: Uint8Array }> = [
      {
        label: "missing LIST/INFO chunk",
        wav: buildTestStreamingWav({ includeInfo: false, sampleCount: 4_800 }),
      },
      {
        label: "ICMT missing AI disclosure marker",
        wav: buildTestStreamingWav({
          includeInfo: true,
          icmt: "Regular archival recording without AI tag",
          isft: "posthumous-tts/fish_audio/s3-pro-free",
          sampleCount: 4_800,
        }),
      },
      {
        label: "missing ISFT generator tag",
        wav: buildTestStreamingWav({
          includeInfo: true,
          icmt: "AI_REPRESENTATION: AI-generated synthetic voice (AI_GENERATED)",
          isft: "",
          sampleCount: 4_800,
        }),
      },
    ];

    for (const candidate of unlabelledStreams) {
      let firstAudioFired = false;
      let headerFired = false;

      let rejected: unknown = null;
      try {
        await player.playStream(streamFromBytes(candidate.wav, 128), {
          onHeader: () => {
            headerFired = true;
          },
          onFirstAudio: () => {
            firstAudioFired = true;
          },
        });
      } catch (err) {
        rejected = err;
        metrics.recordProvenanceRejected();
      }

      expect(rejected, `expected rejection for ${candidate.label}`).toBeInstanceOf(PcmStreamPlayerError);
      expect((rejected as PcmStreamPlayerError).reason).toBe("missing_ai_provenance");
      expect(headerFired).toBe(false);
      expect(firstAudioFired).toBe(false);
      // Zero PCM frames may ever reach the AudioWorklet / speaker before provenance passes.
      expect(worklet.pushCount).toBe(0);
      expect(worklet.pushedSamples).toBe(0);
    }

    const snap = metrics.snapshot();
    expect(snap.provenance.verifiedCount).toBe(0);
    expect(snap.provenance.rejectedCount).toBe(unlabelledStreams.length);
  });

  it("7. Privacy invariant (Invariant 7): JSON-serialised telemetry snapshots contain zero user questions, partial transcripts, subject answers, or arbitrary text even under adversarial input", () => {
    const tracker: ConversationMetricsTracker = createConversationMetricsTracker();

    const sensitiveStrings = [
      "SECRET_EN_QUESTION_1968_HARBOUR",
      "SECRET_PARTIAL_TRANSCRIPT_SUNDAY",
      "SECRET_VI_QUESTION_CHO_CHU_NHAT",
      "SECRET_SUBJECT_ANSWER_DIARY_ENTRY",
      "SECRET_AUDIO_BASE64_PAYLOAD",
      "SECRET_LOCALE_INJECTION",
      "SECRET_TRANSPORT_INJECTION",
    ];

    // Record turns across all three supported streaming transports, attempting adversarial text injection on input.
    const transports: VoiceTransportMode[] = ["pcm_stream", "blob_fallback", "ws_live"];
    transports.forEach((transport, idx) => {
      const adversarialInput = {
        locale: idx % 2 === 0 ? "en" : "vi",
        speechEndMs: 1_000 + idx * 5_000,
        sttCommitMs: 1_150 + idx * 5_000,
        firstLineSseMs: 1_320 + idx * 5_000,
        firstAudioMs: 1_430 + idx * 5_000,
        prefetchDispatched: true,
        prefetchHit: idx !== 1,
        transport,
        endReason: "model",
        provenanceVerified: true,
        // Adversarial fields that must never survive allowlist projection:
        question: sensitiveStrings[0],
        partialTranscript: sensitiveStrings[1],
        transcript: sensitiveStrings[2],
        answer: sensitiveStrings[3],
        audio: sensitiveStrings[4],
      } as unknown as TurnTelemetryInput;

      tracker.recordTurn(adversarialInput);
    });

    // Also attempt invalid enum strings that try to smuggle text through `locale` / `transport` / `endReason`.
    tracker.recordTurn({
      locale: sensitiveStrings[5],
      transport: sensitiveStrings[6],
      endReason: "SECRET_END_REASON",
      speechEndMs: 20_000,
      sttCommitMs: 20_100,
      firstLineSseMs: 20_250,
      firstAudioMs: 20_350,
    } as unknown as TurnTelemetryInput);

    tracker.recordDecisiveBargeIn(18.5);
    tracker.recordBackchannelHold();
    tracker.recordBackchannelResume();
    tracker.recordFalseBargeInSuppressed();
    tracker.recordEchoGraceSuppressed();
    tracker.recordAmbientNoiseSuppressed();

    const snapshot = tracker.snapshot();
    const serialised = JSON.stringify(snapshot);

    // Round-trip must be completely clean JSON with no NaN loss.
    expect(JSON.parse(serialised)).toEqual(snapshot);

    // Zero occurrences of any sensitive string anywhere in the serialised telemetry payload.
    for (const secret of sensitiveStrings) {
      expect(serialised).not.toContain(secret);
    }
    expect(serialised).not.toContain("SECRET_END_REASON");

    // Exhaustive structural check: every string value anywhere in the snapshot belongs strictly to closed metadata enums.
    const allowedStrings = new Set([
      "en",
      "vi",
      "pcm_stream",
      "blob_fallback",
      "ws_live",
      "silence",
      "max_length",
      "model",
    ]);
    function assertOnlyAllowedStrings(node: unknown): void {
      if (typeof node === "string") {
        expect(allowedStrings.has(node), `unexpected free-form string in telemetry: ${node}`).toBe(true);
        return;
      }
      if (Array.isArray(node)) {
        for (const item of node) assertOnlyAllowedStrings(item);
        return;
      }
      if (node !== null && typeof node === "object") {
        for (const value of Object.values(node)) assertOnlyAllowedStrings(value);
      }
    }
    assertOnlyAllowedStrings(snapshot);

    expect(snapshot.transport).toEqual({
      pcm_stream: 1,
      blob_fallback: 1,
      ws_live: 1,
    });
    expect(snapshot.prefetch.dispatchedCount).toBe(3);
    expect(snapshot.prefetch.hitCount).toBe(2);
    expect(snapshot.prefetch.missCount).toBe(1);
    expect(snapshot.prefetch.hitRate).toBeCloseTo(2 / 3, 3);
  });
});
