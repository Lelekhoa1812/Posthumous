import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TalkLine } from "@posthumous/contracts";
import {
  BARGE_IN_GRACE_MS,
  BARGE_IN_MS,
  BARGE_IN_RMS_FLOOR,
  ONSET_MS,
  ONSET_RMS_FLOOR,
  SILENCE_END_MS,
  SPEECH_PROB,
} from "../../src/lib/talk/endpoint";
import type { ScribeStream } from "../../src/lib/talk/scribe-stream";
import { VAD_SAMPLE_RATE, type VoiceFrame } from "../../src/lib/talk/voice-detector";

// ---------------------------------------------------------------------------------------------------------------------
// Minimal test-only React hook harness for Node Vitest (Invariant 8: named mock, tests only)
// ---------------------------------------------------------------------------------------------------------------------

type EffectEntry = {
  deps: readonly unknown[] | undefined;
  fn: () => void | (() => void);
  cleanup: (() => void) | void;
};

type HookHarnessState = {
  active: boolean;
  cursor: number;
  slots: unknown[];
  effects: Map<number, EffectEntry>;
  pendingEffects: Array<{ index: number; fn: () => void | (() => void) }>;
  rerender: (() => void) | null;
};

const mockReactState = vi.hoisted<HookHarnessState>(() => ({
  active: false,
  cursor: 0,
  slots: [],
  effects: new Map(),
  pendingEffects: [],
  rerender: null,
}));

function depsChanged(prev: readonly unknown[] | undefined, next: readonly unknown[] | undefined): boolean {
  if (prev === undefined || next === undefined) return true;
  if (prev.length !== next.length) return true;
  for (let i = 0; i < prev.length; i += 1) {
    if (!Object.is(prev[i], next[i])) return true;
  }
  return false;
}

vi.mock("react", () => ({
  useRef<T>(initial: T): { current: T } {
    const idx = mockReactState.cursor++;
    if (!(idx in mockReactState.slots)) {
      mockReactState.slots[idx] = { current: initial };
    }
    return mockReactState.slots[idx] as { current: T };
  },
  useState<T>(initial: T | (() => T)): [T, (next: T | ((prev: T) => T)) => void] {
    const idx = mockReactState.cursor++;
    if (!(idx in mockReactState.slots)) {
      mockReactState.slots[idx] = typeof initial === "function" ? (initial as () => T)() : initial;
    }
    const setState = (next: T | ((prev: T) => T)) => {
      const prev = mockReactState.slots[idx] as T;
      const value = typeof next === "function" ? (next as (p: T) => T)(prev) : next;
      if (Object.is(prev, value)) return;
      mockReactState.slots[idx] = value;
      mockReactState.rerender?.();
    };
    return [mockReactState.slots[idx] as T, setState];
  },
  useCallback<T extends (...args: never[]) => unknown>(fn: T, deps: readonly unknown[]): T {
    const idx = mockReactState.cursor++;
    const prev = mockReactState.slots[idx] as { fn: T; deps: readonly unknown[] } | undefined;
    if (!prev || depsChanged(prev.deps, deps)) {
      mockReactState.slots[idx] = { fn, deps };
      return fn;
    }
    return prev.fn;
  },
  useEffect(fn: () => void | (() => void), deps?: readonly unknown[]): void {
    const idx = mockReactState.cursor++;
    const prev = mockReactState.effects.get(idx);
    if (!prev || depsChanged(prev.deps, deps)) {
      mockReactState.pendingEffects.push({ index: idx, fn });
      mockReactState.effects.set(idx, { deps, fn, cleanup: prev?.cleanup });
    }
  },
  useId(): string {
    return "test-id";
  },
  useSyncExternalStore<T>(_sub: () => () => void, getSnap: () => T): T {
    return getSnap();
  },
}));

function mountHook<P, R>(hook: (props: P) => R, initialProps: P) {
  mockReactState.slots = [];
  mockReactState.effects = new Map();
  mockReactState.pendingEffects = [];
  mockReactState.active = true;

  let currentProps = initialProps;
  let currentResult!: R;
  let rendering = false;

  const render = () => {
    if (!mockReactState.active || rendering) return;
    rendering = true;
    try {
      mockReactState.cursor = 0;
      mockReactState.pendingEffects = [];
      currentResult = hook(currentProps);
      const toRun = [...mockReactState.pendingEffects];
      mockReactState.pendingEffects = [];
      for (const item of toRun) {
        const entry = mockReactState.effects.get(item.index);
        if (entry?.cleanup) entry.cleanup();
        const cleanup = item.fn();
        if (entry) entry.cleanup = cleanup;
      }
    } finally {
      rendering = false;
    }
  };

  mockReactState.rerender = render;
  render();

  return {
    get current(): R {
      return currentResult;
    },
    rerender(nextProps: P) {
      currentProps = nextProps;
      render();
    },
    unmount() {
      mockReactState.active = false;
      mockReactState.rerender = null;
      for (const entry of mockReactState.effects.values()) {
        if (entry.cleanup) entry.cleanup();
      }
      mockReactState.effects.clear();
      mockReactState.slots = [];
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Named mocks for voice detector, smart-turn, scribe-stream, and turns route dependencies (Invariant 8)
// ---------------------------------------------------------------------------------------------------------------------

type MockScribeInstance = ScribeStream & {
  pushedChunks: Float32Array[];
  commitCalls: number;
  closeCalls: number;
  resolveCommit: (value: string | null) => void;
  triggerExternalClose: () => void;
};

const mockHandsFreeDeps = vi.hoisted(() => ({
  frameHandler: null as ((frame: VoiceFrame) => void) | null,
  detectorDestroyed: 0,
  scribeInstances: [] as MockScribeInstance[],
}));

vi.mock("@/lib/talk/voice-detector", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/lib/talk/voice-detector")>();
  return {
    ...actual,
    createVoiceDetector: vi.fn(async (_stream: MediaStream, onFrame: (frame: VoiceFrame) => void) => {
      mockHandsFreeDeps.frameHandler = onFrame;
      return {
        start: vi.fn(async () => undefined),
        destroy: vi.fn(async () => {
          mockHandsFreeDeps.detectorDestroyed += 1;
        }),
      };
    }),
  };
});

vi.mock("@/lib/talk/smart-turn", () => ({
  SMART_TURN_SAMPLES: 16_000 * 8,
  loadSmartTurn: vi.fn(async () => undefined),
  predictComplete: vi.fn(async () => null),
  isTurnComplete: vi.fn(() => false),
}));

vi.mock("@/lib/talk/scribe-stream", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/lib/talk/scribe-stream")>();
  return {
    ...actual,
    createScribeStream: vi.fn((opts: { onClose?: () => void }) => {
      let usable = true;
      let closed = false;
      let pendingResolve: ((value: string | null) => void) | null = null;
      const listeners = new Set<(text: string) => void>();

      const instance: MockScribeInstance = {
        pushedChunks: [],
        commitCalls: 0,
        closeCalls: 0,
        pushAudio(samples: Float32Array) {
          if (!usable || closed) return;
          instance.pushedChunks.push(new Float32Array(samples));
        },
        commit() {
          instance.commitCalls += 1;
          if (!usable || closed) return Promise.resolve(null);
          return new Promise<string | null>((resolve) => {
            pendingResolve = resolve;
          });
        },
        onPartial(cb: (text: string) => void) {
          listeners.add(cb);
          return () => listeners.delete(cb);
        },
        isUsable() {
          return usable && !closed;
        },
        close() {
          if (closed) return;
          closed = true;
          usable = false;
          instance.closeCalls += 1;
          if (pendingResolve) {
            const r = pendingResolve;
            pendingResolve = null;
            r(null);
          }
          opts.onClose?.();
        },
        resolveCommit(value: string | null) {
          const r = pendingResolve;
          pendingResolve = null;
          r?.(value);
        },
        triggerExternalClose() {
          if (closed) return;
          closed = true;
          usable = false;
          if (pendingResolve) {
            const r = pendingResolve;
            pendingResolve = null;
            r(null);
          }
          opts.onClose?.();
        },
      };
      mockHandsFreeDeps.scribeInstances.push(instance);
      return instance;
    }),
  };
});

const mockTurnRouteDeps = vi.hoisted(() => ({
  apiActor: vi.fn(),
  admitTalkTurn: vi.fn(),
  runTalkTurn: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  Unauthenticated: class MockUnauthenticated extends Error {},
  apiActor: mockTurnRouteDeps.apiActor,
  checkSameOrigin: () => null,
  readCapped: async (req: Request) => new Uint8Array(await req.arrayBuffer()),
  problem: (status: number, error: string) =>
    new Response(JSON.stringify({ error }), { status, headers: { "content-type": "application/json" } }),
}));

vi.mock("@posthumous/services", () => ({
  ServiceError: class MockServiceError extends Error {},
  TALK_HEARTBEAT_MS: 50,
  admitTalkTurn: mockTurnRouteDeps.admitTalkTurn,
  encodeHeartbeat: () => ": heartbeat\n\n",
  encodeSse: (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`,
  runTalkTurn: mockTurnRouteDeps.runTalkTurn,
  talkErrorCode: () => "turn_failed",
}));

import {
  INTER_LINE_GAP_MS,
  MISSED_NOTE_CLEAR_MS,
  nextSegmentTarget,
  recomputeUnheardIndices,
  resolveBargeInState,
  shouldSuppressIncomingAudio,
} from "../../src/components/talk/talk-room";
import {
  HISTORY_MS,
  PRE_ROLL_MS,
  SCRIBE_RECONNECT_DELAY_MS,
  useHandsFree,
} from "../../src/components/talk/use-hands-free";
import { cueLocale } from "../../src/lib/talk/cue-language";
import { CUE_COUNT, CUE_SETTLE_FADE_MS, SECOND_CUE_AFTER_MS, SECOND_CUE_GAP_MS, THINKING_CUE_AFTER_MS, useThinkingCue } from "../../src/components/talk/use-thinking-cue";
import { POST as postTalkTurn } from "../../src/app/api/v1/talk/[sessionId]/turns/route";

function makeLine(voice: "SPEAK" | "TEXT_ONLY", text = "sample"): TalkLine {
  return {
    kind: voice === "SPEAK" ? "DIRECT" : "UNKNOWN",
    language: "en",
    voice,
    text,
    sources: [],
  };
}

async function flushMicrotasks(rounds = 6): Promise<void> {
  for (let i = 0; i < rounds; i += 1) {
    await Promise.resolve();
  }
}

function makeFrameSamples(durationMs: number, amplitude: number): Float32Array {
  const count = Math.round((VAD_SAMPLE_RATE * durationMs) / 1000);
  const out = new Float32Array(count);
  out.fill(amplitude);
  return out;
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  mockHandsFreeDeps.frameHandler = null;
  mockHandsFreeDeps.detectorDestroyed = 0;
  mockHandsFreeDeps.scribeInstances.length = 0;
});

// ---------------------------------------------------------------------------------------------------------------------
// 1. PCM inter-segment prefetch & barge-in gap hold (talk-room.tsx)
// ---------------------------------------------------------------------------------------------------------------------

describe("Wave 12A — TalkRoom PCM inter-segment prefetch & barge-in gap hold", () => {
  it("prefetches (index, segment + 1) while more segments remain, then (speakable[pos + 1], 0), then null", () => {
    const speakable = [0, 2]; // line 1 is TEXT_ONLY
    expect(
      nextSegmentTarget({ speakable, position: 0, index: 0, segment: 0, segmentCount: 3 }),
    ).toEqual({ index: 0, segment: 1 });
    expect(
      nextSegmentTarget({ speakable, position: 0, index: 0, segment: 1, segmentCount: 3 }),
    ).toEqual({ index: 0, segment: 2 });
    // Last segment of line 0 advances to segment 0 of next speakable line (index 2).
    expect(
      nextSegmentTarget({ speakable, position: 0, index: 0, segment: 2, segmentCount: 3 }),
    ).toEqual({ index: 2, segment: 0 });
    // Last segment of last speakable line has nothing left to prefetch.
    expect(
      nextSegmentTarget({ speakable, position: 1, index: 2, segment: 0, segmentCount: 1 }),
    ).toBeNull();
  });

  it("holds barge-in during PCM inter-segment pause(gapAfterMs) instead of aborting to stopVoice", () => {
    const lines = [makeLine("SPEAK", "First sentence. Second sentence."), makeLine("SPEAK", "Next line.")];
    const resolution = resolveBargeInState({
      lines,
      mode: "pcm",
      playing: null, // cleared while awaiting pause(gapAfterMs)
      next: { index: 0, segment: 1, position: 0 },
      lastFinished: null,
      pcmPlayedMs: 0,
      audioState: null,
    });

    expect(resolution).toEqual({
      kind: "hold",
      pauseAudioInPlace: false,
      heard: { lastFullLineIndex: null, cutLineIndex: 0 },
      unheard: [0, 1],
      resume: { position: 0, segment: 1, lastFinished: null },
    });
  });

  it("holds barge-in during segment fetch for a subsequent speakable line across TEXT_ONLY lines", () => {
    const lines = [makeLine("SPEAK", "Line 0"), makeLine("TEXT_ONLY", "Quiet"), makeLine("SPEAK", "Line 2")];
    const resolution = resolveBargeInState({
      lines,
      mode: "pcm",
      playing: null,
      next: { index: 2, segment: 0, position: 1 },
      lastFinished: 0,
      pcmPlayedMs: null,
      audioState: null,
    });

    expect(resolution).toEqual({
      kind: "hold",
      pauseAudioInPlace: false,
      heard: { lastFullLineIndex: 1, cutLineIndex: 2 },
      unheard: [2],
      resume: { position: 1, segment: 0, lastFinished: 0 },
    });
  });

  it("holds barge-in in <audio> mode during breath gap when audio.paused is true", () => {
    const lines = [makeLine("SPEAK", "Part A. Part B.")];
    const resolution = resolveBargeInState({
      lines,
      mode: "audio",
      playing: null,
      next: { index: 0, segment: 1, position: 0 },
      lastFinished: null,
      pcmPlayedMs: null,
      audioState: { currentTimeMs: 1400, paused: true },
    });

    expect(resolution).toEqual({
      kind: "hold",
      pauseAudioInPlace: false,
      heard: { lastFullLineIndex: null, cutLineIndex: 0 },
      unheard: [0],
      resume: { position: 0, segment: 1, lastFinished: null },
    });
  });

  it("pauses <audio> in place only when actively playing, and stops only when all speakable lines finished", () => {
    const lines = [makeLine("SPEAK", "Only line")];
    const inPlace = resolveBargeInState({
      lines,
      mode: "audio",
      playing: { index: 0, segment: 0, position: 0 },
      next: null,
      lastFinished: null,
      pcmPlayedMs: null,
      audioState: { currentTimeMs: 620, paused: false },
    });
    expect(inPlace).toEqual({
      kind: "hold",
      pauseAudioInPlace: true,
      heard: { lastFullLineIndex: null, cutLineIndex: 0 },
      unheard: [0],
      resume: null,
    });

    const finished = resolveBargeInState({
      lines,
      mode: "pcm",
      playing: null,
      next: null,
      lastFinished: 0,
      pcmPlayedMs: 0,
      audioState: null,
    });
    expect(finished).toEqual({ kind: "stop" });
  });

  it("wires PCM prefetch, AudioContext thinking cue, non-blocking cancel, and missed-note auto-clear in TalkRoom", () => {
    const source = readFileSync(resolve(__dirname, "../../src/components/talk/talk-room.tsx"), "utf8");
    // PCM inter-segment prefetch is active inside tryPlaySegmentPcm and no `!canUsePcmStream()` gate blocks it in playAnswer.
    expect(source).toContain("prefetchNext();");
    const playAnswerIdx = source.indexOf("async function playAnswer(");
    const playAnswerSlice = source.slice(playAnswerIdx, playAnswerIdx + 6500);
    expect(playAnswerSlice).not.toContain("if (!canUsePcmStream())");
    // Thinking cue receives the shared pcmAudioContext getter for Safari/iOS resume.
    expect(source).toContain("audioContext: () => pcmAudioContext.current");
    // ask() updates turnAbort.current before aborting/cancelling previous turn and fires /cancel non-blocking.
    const askIdx = source.indexOf("async function ask(");
    const askSlice = source.slice(askIdx, askIdx + 1500);
    expect(askSlice).not.toContain("await stopTurn()");
    expect(askSlice).toContain("turnAbort.current = controller;");
    expect(askSlice).toContain("void cancelOnServer(previousRequest)");
    // CX-04: every cancel names the question it stops.
    expect(source).toContain("body: JSON.stringify(requestId ? { requestId } : {})");
    // Missed note auto-clears after 3s and on speechStart.
    expect(MISSED_NOTE_CLEAR_MS).toBe(3000);
    expect(INTER_LINE_GAP_MS).toBe(350);
    expect(source).toContain("onSpeechStart: () => {");
    expect(source).toContain("clearMissedNote()");
    // Wave 16B: role="log", useId() for story dialog, closing guard, thinking barge-in cancel, local pause/resume.
    expect(source).toContain('role="log" aria-live={transcriptLive(voiceOn, voiceAvailable, restoreSettled)} aria-relevant="additions text"');
    expect(source).not.toContain('id="story-title"');
    expect(source).toContain("closingRef");
    expect(source).toContain("disabled={!typedAskAllowed(phase, hands.transcribing || holdTranscribing || holdMicStarting || (handsFreeOn && !hands.active) || closing || originalOpening) || offlineAskBlocked(online) || sessionId === null}");
    // A barge-in while the answer is still being prepared cancels that question and offers Ask again.
    const bargeIdx = source.indexOf("function bargeIn()");
    const bargeSlice = source.slice(bargeIdx, bargeIdx + 1400);
    expect(bargeSlice).toContain("cancelConfirmed(result.ok, result.status)");
    expect(bargeSlice).toContain("stopWaitingExchange(item.lines.length, false)");
    expect(bargeSlice).toContain("cancelPrefetch()");
    expect(bargeSlice).toContain("setThinkingStartedAt(null)");
    expect(source).not.toContain("console.log(\"[talk] continuation merge rate\"");
    expect(source).toContain("retryAfterSeconds(response.headers.get(\"retry-after\"))");
    expect(source).toContain("rateLimitReady");
    expect(source).toContain("retryWaitLabel");
    expect(source).toContain("retryWaitRemainingSeconds");
    expect(source).toContain("rateLimitStatus");
    expect(source).toContain("copy.rateLimitReady");
    expect(source).toContain("composerCountVisible");
    expect(source).toContain("copy.composerLeft");
    expect(source).toContain("aria-busy={talkRoomBusy(phase, hands.transcribing || holdTranscribing || holdMicStarting, originalOpening || closing || handsState === \"starting\")}");
    expect(source).toContain("answerReadyNote");
    expect(source).toContain("copy.answerReady");
    expect(source).toContain("stopWaitingExchange");
    expect(source).toContain("stoppedReplyActionsOpen");
    expect(source).toContain("jumpToLatestVisible");
    expect(source).toContain("copy.jumpToLatest");
    expect(source).toContain("askAgainVisible");
    expect(source).toContain("failedExchangeNote");
    expect(source).toContain("thinkingElapsedLabel");
    expect(source).toContain("waitElapsedVisible");
    expect(source).toContain('aria-hidden="true"');
    expect(source).toContain("cancelConfirmed");
    expect(source).toContain("turn_cancel_unconfirmed");
    expect(source).toContain("event.key !== \"Escape\"");
    expect(source).toContain("escapeStopsTurn");
    expect(source).toContain("composerTypingStopsVoice");
    expect(source).toContain("restoreFailedDraft");
    expect(source).toContain("pageHideCancelsTurn");
    expect(source).toContain("rating={item.rating}");
    expect(source).toContain("onlineResumeReady");
    expect(source).toContain("copy.onlineReady");
    expect(source).toContain("streamDropIssue");
    expect(source).toContain("roomOfflineNotice");
    expect(source).toContain("copy.offlineIdle");
    expect(source).toContain("transcriptSpeaker");
    expect(source).toContain("composerPrimaryKind");
    expect(source).toContain("typedAskAllowed");
    expect(source).toContain("copy.stopped");
    expect(source).toContain("shouldFollowTranscript");
    expect(source).toContain("copy.answering");
    expect(source).toContain("copy.copyReply");
    expect(source).toContain("copyReplyText");
    expect(source).toContain("copy.aiTextLabel");
    expect(source).toContain("copy.quoteReply");
    expect(source).toContain("quoteReplyDraft");
    expect(source).toContain("quoteReplyForComposer");
    expect(source).toContain("quoteReplyMayReplace");
    expect(source).toContain("copy.quoteReplyCut");
    expect(source).toContain("copy.quoteReplyKeepDraft");
    expect(source).toContain("isPauseCommand");
    expect(source).toContain("isResumeCommand");
    expect(source).toContain("unlockAudioForGesture()");

    // Pure helpers: unheard recomputation & incoming audio suppression.
    const threeLines = [makeLine("SPEAK", "L0"), makeLine("TEXT_ONLY", "L1"), makeLine("SPEAK", "L2")];
    expect(recomputeUnheardIndices(threeLines, 0, null)).toEqual([0, 1, 2]);
    expect(recomputeUnheardIndices(threeLines, 2, 1)).toEqual([2]);
    expect(shouldSuppressIncomingAudio({ userHearing: true, hasHeld: false, hasLocalPause: false })).toBe(true);
    expect(shouldSuppressIncomingAudio({ userHearing: false, hasHeld: true, hasLocalPause: false })).toBe(true);
    expect(shouldSuppressIncomingAudio({ userHearing: false, hasHeld: false, hasLocalPause: true })).toBe(true);
    expect(shouldSuppressIncomingAudio({ userHearing: false, hasHeld: false, hasLocalPause: false })).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// 2. Thinking cue pending-play() abort after settle() + Safari/iOS AudioContext resume (use-thinking-cue.ts)
// ---------------------------------------------------------------------------------------------------------------------

describe("Wave 12A — useThinkingCue pending-play() abort and AudioContext resume", () => {
  let mockAudios: MockAudioElement[];
  let origWindow: unknown;
  let origDocument: unknown;
  let origAudio: unknown;
  let origFetch: unknown;
  let origCreateObjectURL: unknown;
  let origRevokeObjectURL: unknown;

  class MockAudioElement {
    src = "";
    preload = "";
    volume = 1;
    currentTime = 0;
    paused = true;
    playCalls = 0;
    pauseCalls = 0;
    attrs = new Map<string, string>();
    listeners = new Map<string, Set<() => void>>();

    setAttribute(k: string, v: string) {
      this.attrs.set(k, v);
    }

    addEventListener(type: string, cb: () => void) {
      let set = this.listeners.get(type);
      if (!set) {
        set = new Set();
        this.listeners.set(type, set);
      }
      set.add(cb);
    }

    removeEventListener(type: string, cb: () => void) {
      this.listeners.get(type)?.delete(cb);
    }

    play(): Promise<void> {
      this.playCalls += 1;
      this.paused = false;
      return new Promise<void>((resolve) => {
        this.pendingPlayResolvers.push(resolve);
      });
    }

    pendingPlayResolvers: Array<() => void> = [];

    pause(): void {
      this.pauseCalls += 1;
      this.paused = true;
    }

    resolvePlay(index = 0): void {
      const r = this.pendingPlayResolvers.splice(index, 1)[0];
      r?.();
    }
  }

  beforeEach(() => {
    vi.useFakeTimers();
    mockAudios = [];
    origWindow = globalThis.window;
    origDocument = globalThis.document;
    origAudio = globalThis.Audio;
    origFetch = globalThis.fetch;
    origCreateObjectURL = URL.createObjectURL;
    origRevokeObjectURL = URL.revokeObjectURL;

    Object.defineProperty(globalThis, "window", {
      value: {
        setTimeout: globalThis.setTimeout.bind(globalThis),
        clearTimeout: globalThis.clearTimeout.bind(globalThis),
      },
      configurable: true,
    });
    Object.defineProperty(globalThis, "document", {
      value: { visibilityState: "visible" },
      configurable: true,
    });
    class TrackedMockAudio extends MockAudioElement {
      constructor() {
        super();
        mockAudios.push(this);
      }
    }
    Object.defineProperty(globalThis, "Audio", {
      value: TrackedMockAudio,
      configurable: true,
    });
    Object.defineProperty(globalThis, "fetch", {
      value: vi.fn(async () => ({
        ok: true,
        blob: async () => new Blob([new Uint8Array([1, 2, 3])], { type: "audio/mpeg" }),
      })),
      configurable: true,
    });
    URL.createObjectURL = vi.fn(() => "blob:mock-cue-url");
    URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => {
    Object.defineProperty(globalThis, "window", { value: origWindow, configurable: true });
    Object.defineProperty(globalThis, "document", { value: origDocument, configurable: true });
    Object.defineProperty(globalThis, "Audio", { value: origAudio, configurable: true });
    Object.defineProperty(globalThis, "fetch", { value: origFetch, configurable: true });
    URL.createObjectURL = origCreateObjectURL as typeof URL.createObjectURL;
    URL.revokeObjectURL = origRevokeObjectURL as typeof URL.revokeObjectURL;
  });

  it("aborts and pauses a cue whose play() resolves after settle(), preventing overlap over answer audio", async () => {
    const mockCtxState: { state: AudioContextState; resume: () => Promise<void> } = {
      state: "suspended",
      resume: async () => undefined,
    };
    const resumeSpy = vi.fn(async () => {
      mockCtxState.state = "running";
    });
    mockCtxState.resume = resumeSpy;
    const mockCtx = mockCtxState as unknown as AudioContext;

    const hook = mountHook(useThinkingCue, {
      sessionId: "sess-1",
      locale: "en" as const,
      wanted: () => true,
      audioContext: () => mockCtx,
    });

    hook.current.begin();
    // Wait until THINKING_CUE_AFTER_MS fires and triggers clip + AudioContext resume + element.play()
    await vi.advanceTimersByTimeAsync(THINKING_CUE_AFTER_MS);
    await flushMicrotasks(12);

    expect(resumeSpy).toHaveBeenCalledTimes(1);
    expect(mockAudios).toHaveLength(1);
    const audio = mockAudios[0]!;
    expect(audio.playCalls).toBe(1);
    expect(hook.current.playing).toBe(false);

    // Answer arrives while audio.play() is still pending -> settle() resolves immediately and revokes ownership.
    await hook.current.settle();
    const pausesAfterSettle = audio.pauseCalls;
    expect(pausesAfterSettle).toBeGreaterThanOrEqual(1);
    expect(audio.paused).toBe(true);

    // Now the stale play() promise resolves asynchronously -> must immediately pause again and never mark playing.
    audio.resolvePlay();
    await flushMicrotasks(8);

    expect(audio.pauseCalls).toBeGreaterThan(pausesAfterSettle);
    expect(audio.paused).toBe(true);
    expect(audio.currentTime).toBe(0);
    expect(hook.current.playing).toBe(false);

    hook.unmount();
  });

  it("does not pause a newer begin() run when an older superseded play() resolves late", async () => {
    const hook = mountHook(useThinkingCue, {
      sessionId: "sess-2",
      locale: "en" as const,
      wanted: () => true,
    });

    // Run 1 starts and its play() stays pending.
    hook.current.begin();
    await vi.advanceTimersByTimeAsync(THINKING_CUE_AFTER_MS);
    await flushMicrotasks(12);
    const audio = mockAudios[0]!;
    expect(audio.playCalls).toBe(1);

    // Run 1 is settled, then Run 2 begins and claims ownership of the shared Audio element.
    await hook.current.settle();
    hook.current.begin();
    await vi.advanceTimersByTimeAsync(THINKING_CUE_AFTER_MS);
    await flushMicrotasks(12);
    expect(audio.playCalls).toBe(2);

    // Run 2's play() resolves first (now actively playing).
    audio.resolvePlay(1);
    await flushMicrotasks(8);
    expect(hook.current.playing).toBe(true);
    const pausesBeforeStale = audio.pauseCalls;

    // Now Run 1's stale play() resolves late -> activeOwnerToken belongs to Run 2, so Run 2 must NOT be paused.
    audio.resolvePlay(0);
    await flushMicrotasks(8);
    expect(audio.pauseCalls).toBe(pausesBeforeStale);
    expect(audio.paused).toBe(false);
    expect(hook.current.playing).toBe(true);

    hook.unmount();
  });

  const cueFetches = () => (globalThis.fetch as unknown as { mock: { calls: unknown[][] } }).mock.calls.map((call) => String(call[0]));
  const finishCue = async (audio: MockAudioElement) => {
    audio.resolvePlay(0);
    await flushMicrotasks(8);
    for (const listener of [...(audio.listeners.get("ended") ?? [])]) listener();
    await flushMicrotasks(8);
  };

  it("says one more cue when the answer is still not there, with a different phrase", async () => {
    const hook = mountHook(useThinkingCue, { sessionId: "sess-late", locale: "vi" as const, wanted: () => true });

    hook.current.begin();
    await vi.advanceTimersByTimeAsync(THINKING_CUE_AFTER_MS);
    await flushMicrotasks(12);
    await finishCue(mockAudios[0]!);
    expect(cueFetches()).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(SECOND_CUE_AFTER_MS - THINKING_CUE_AFTER_MS);
    await flushMicrotasks(12);
    expect(mockAudios[0]!.playCalls).toBe(2);
    expect(cueFetches()).toHaveLength(2);
    expect(cueFetches()[1]).not.toBe(cueFetches()[0]);

    await vi.advanceTimersByTimeAsync(SECOND_CUE_AFTER_MS * 3);
    await flushMicrotasks(12);
    expect(cueFetches()).toHaveLength(2);
    hook.unmount();
  });

  it("makes no second clip when the answer arrives first, or when the turn is stopped", async () => {
    const hook = mountHook(useThinkingCue, { sessionId: "sess-quick", locale: "en" as const, wanted: () => true });

    hook.current.begin();
    await vi.advanceTimersByTimeAsync(THINKING_CUE_AFTER_MS);
    await flushMicrotasks(12);
    await finishCue(mockAudios[0]!);
    await hook.current.settle();
    await vi.advanceTimersByTimeAsync(SECOND_CUE_AFTER_MS * 2);
    expect(cueFetches()).toHaveLength(1);

    hook.current.begin();
    hook.current.stop();
    await vi.advanceTimersByTimeAsync(SECOND_CUE_AFTER_MS * 2);
    expect(mockAudios[0]!.playCalls).toBe(1);
    hook.unmount();
  });

  it("follows a first cue whose audio came late, after a short quiet", async () => {
    const hook = mountHook(useThinkingCue, { sessionId: "sess-slow", locale: "en" as const, wanted: () => true });

    hook.current.begin("vi");
    await vi.advanceTimersByTimeAsync(SECOND_CUE_AFTER_MS + 1500);
    await flushMicrotasks(12);
    await finishCue(mockAudios[0]!);
    await vi.advanceTimersByTimeAsync(SECOND_CUE_GAP_MS - 600);
    expect(mockAudios[0]!.playCalls).toBe(1);
    await vi.advanceTimersByTimeAsync(1200);
    await flushMicrotasks(12);
    expect(mockAudios[0]!.playCalls).toBe(2);
    // Both clips are in the language of the question, not of the screen.
    expect(cueFetches().every((url) => url.includes("locale=vi"))).toBe(true);
    hook.current.stop();
    hook.unmount();
  });

  it("reads the language of the question for the cue", () => {
    expect(cueLocale("Mẹ kể con nghe chuyến đi Đà Lạt đi", "en")).toBe("vi");
    expect(cueLocale("When did she move to Huế?", "vi")).toBe("en");
    expect(cueLocale("Cay chanh tuoi ngay nao", "vi")).toBe("vi");
    expect(cueLocale("Me sinh nam nao", "en")).toBe("en");
  });

  it("never starts the second cue over a first cue that is still playing", async () => {
    const hook = mountHook(useThinkingCue, { sessionId: "sess-long", locale: "en" as const, wanted: () => true });

    hook.current.begin();
    await vi.advanceTimersByTimeAsync(SECOND_CUE_AFTER_MS + 100);
    await flushMicrotasks(12);
    expect(mockAudios[0]!.playCalls).toBe(1);
    expect(cueFetches()).toHaveLength(1);
    await hook.current.stop();
    hook.unmount();
  });

  it("rotates across all 6 cues without back-to-back repeats and fades out quickly on settle()", async () => {
    expect(CUE_COUNT).toBe(6);
    const fetchedUrls: string[] = [];
    Object.defineProperty(globalThis, "fetch", {
      value: vi.fn(async (url: string) => {
        fetchedUrls.push(String(url));
        return {
          ok: true,
          blob: async () => new Blob([new Uint8Array([1, 2, 3])], { type: "audio/mpeg" }),
        };
      }),
      configurable: true,
    });

    const hook = mountHook(useThinkingCue, {
      sessionId: "sess-bag",
      locale: "en" as const,
      wanted: () => true,
    });

    const seen: number[] = [];
    for (let i = 0; i < CUE_COUNT; i += 1) {
      hook.current.begin();
      await flushMicrotasks(4);
      const lastUrl = fetchedUrls[fetchedUrls.length - 1] ?? "";
      const match = lastUrl.match(/cue=(\d+)/);
      expect(match).not.toBeNull();
      const idx = Number(match![1]);
      if (seen.length > 0) expect(idx).not.toBe(seen[seen.length - 1]);
      seen.push(idx);
    }
    expect(new Set(seen).size).toBe(CUE_COUNT);

    // Start playing a cue, then call settle() -> settles within CUE_SETTLE_FADE_MS (+ guard margin), well under 2500 ms.
    hook.current.begin();
    await vi.advanceTimersByTimeAsync(THINKING_CUE_AFTER_MS);
    await flushMicrotasks(12);
    const audio = mockAudios[0]!;
    audio.resolvePlay(audio.pendingPlayResolvers.length - 1);
    await flushMicrotasks(8);
    expect(hook.current.playing).toBe(true);

    let settled = false;
    const settlePromise = hook.current.settle().then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(CUE_SETTLE_FADE_MS + 32);
    await settlePromise;
    expect(settled).toBe(true);
    expect(audio.paused).toBe(true);

    hook.unmount();
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// 3. Scribe WS cross-turn isolation, idle reconnect, & HISTORY_MS = 2500 (use-hands-free.ts)
// ---------------------------------------------------------------------------------------------------------------------

describe("Wave 12A — useHandsFree Scribe WS isolation, idle reconnect & barge-in pre-roll window", () => {
  let origWindow: unknown;
  let origDocument: unknown;
  let origNavigator: unknown;
  let origWebSocket: unknown;
  let origFetch: unknown;
  let visibilityState: "visible" | "hidden";
  let visibilityListeners: Set<() => void>;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    visibilityState = "visible";
    visibilityListeners = new Set();

    origWindow = globalThis.window;
    origDocument = globalThis.document;
    origNavigator = globalThis.navigator;
    origWebSocket = globalThis.WebSocket;
    origFetch = globalThis.fetch;

    Object.defineProperty(globalThis, "window", {
      value: {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        setTimeout: globalThis.setTimeout.bind(globalThis),
        clearTimeout: globalThis.clearTimeout.bind(globalThis),
      },
      configurable: true,
    });
    Object.defineProperty(globalThis, "document", {
      value: {
        get visibilityState() {
          return visibilityState;
        },
        addEventListener: (_type: string, cb: () => void) => visibilityListeners.add(cb),
        removeEventListener: (_type: string, cb: () => void) => visibilityListeners.delete(cb),
      },
      configurable: true,
    });
    Object.defineProperty(globalThis, "navigator", {
      value: {
        mediaDevices: {
          getUserMedia: vi.fn(async () => ({
            getTracks: () => [{ stop: vi.fn(), enabled: true }],
            getAudioTracks: () => [{ stop: vi.fn(), enabled: true }],
          })),
        },
      },
      configurable: true,
    });
    Object.defineProperty(globalThis, "WebSocket", {
      value: function MockWsPlaceholder() {
        return {};
      },
      configurable: true,
    });

    let tokenSeq = 0;
    fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("/transcribe/token")) {
        tokenSeq += 1;
        return new Response(
          JSON.stringify({ token: `tok_${tokenSeq}`, expiresAt: new Date(Date.now() + 120_000).toISOString() }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.includes("/transcribe?locale=")) {
        return new Response(JSON.stringify({ text: "batch fallback turn two" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response("{}", { status: 200 });
    });
    Object.defineProperty(globalThis, "fetch", { value: fetchMock, configurable: true });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, "window", { value: origWindow, configurable: true });
    Object.defineProperty(globalThis, "document", { value: origDocument, configurable: true });
    Object.defineProperty(globalThis, "navigator", { value: origNavigator, configurable: true });
    Object.defineProperty(globalThis, "WebSocket", { value: origWebSocket, configurable: true });
    Object.defineProperty(globalThis, "fetch", { value: origFetch, configurable: true });
  });

  function pushFrames(count: number, frameMs: number, speechProb: number, amplitude: number) {
    const handler = mockHandsFreeDeps.frameHandler;
    if (!handler) throw new Error("voice detector frame handler not registered");
    for (let i = 0; i < count; i += 1) {
      handler({ speechProb, samples: makeFrameSamples(frameMs, amplitude) });
    }
  }

  it("keeps HISTORY_MS = 2500 (>= BARGE_IN_GRACE_MS + BARGE_IN_MS + PRE_ROLL_MS) and preserves grace-window speech", async () => {
    expect(HISTORY_MS).toBe(2500);
    expect(HISTORY_MS).toBeGreaterThanOrEqual(BARGE_IN_GRACE_MS + BARGE_IN_MS + PRE_ROLL_MS);

    const onBargeIn = vi.fn();
    const onSpeechStart = vi.fn();
    const hook = mountHook(useHandsFree, {
      enabled: true,
      sessionId: "sess-preroll",
      locale: "en" as const,
      agentSpeaking: true,
      onTranscript: vi.fn(),
      onSpeechStart,
      onBargeIn,
      onMissed: vi.fn(),
      onFailed: vi.fn(),
    });
    await flushMicrotasks(12);
    expect(mockHandsFreeDeps.scribeInstances).toHaveLength(1);
    const ws = mockHandsFreeDeps.scribeInstances[0]!;

    // Feed 32 ms voiced frames above barge-in RMS floor starting right at t = 0 during agentSpeaking grace window.
    // Total 1600 ms (> BARGE_IN_GRACE_MS 1000 + BARGE_IN_MS 500) so bargeIn + speechStart fire around t = 1504 ms.
    const frameMs = 32;
    const framesToBargeIn = Math.ceil((BARGE_IN_GRACE_MS + BARGE_IN_MS) / frameMs) + 2;
    pushFrames(framesToBargeIn, frameMs, SPEECH_PROB, BARGE_IN_RMS_FLOOR * 4);

    expect(onBargeIn).toHaveBeenCalledTimes(1);
    expect(onSpeechStart).toHaveBeenCalledTimes(1);
    // Every voiced frame from t = 0 through barge-in onset must be preserved in pre-roll (not clipped at 1000 ms).
    const pushedSamples = ws.pushedChunks.reduce((sum, c) => sum + c.length, 0);
    const pushedMs = (pushedSamples / VAD_SAMPLE_RATE) * 1000;
    expect(pushedMs).toBeGreaterThanOrEqual(BARGE_IN_GRACE_MS + BARGE_IN_MS);

    hook.unmount();
  });

  it("detaches scribeRef on turnEnded so Turn 2 never pushes pre-roll into Turn 1's committing WS, then closes WS1 and warms WS2", async () => {
    const transcripts: string[] = [];
    const hook = mountHook(useHandsFree, {
      enabled: true,
      sessionId: "sess-iso",
      locale: "en" as const,
      agentSpeaking: false,
      onTranscript: (text) => transcripts.push(text),
      onBargeIn: vi.fn(),
      onMissed: vi.fn(),
      onFailed: vi.fn(),
    });
    await flushMicrotasks(12);
    expect(mockHandsFreeDeps.scribeInstances).toHaveLength(1);
    const ws1 = mockHandsFreeDeps.scribeInstances[0]!;

    // Turn 1: speak for ~1600 ms (past ONSET_MS and SHORT_UTTERANCE_MS) then silence past SILENCE_END_MS.
    pushFrames(52, 32, SPEECH_PROB, ONSET_RMS_FLOOR * 4); // 1664 ms voiced
    pushFrames(Math.ceil(SILENCE_END_MS / 32) + 2, 32, 0.05, 0.0005); // > 1500 ms silence -> turnEnded
    await flushMicrotasks(12);

    expect(ws1.commitCalls).toBe(1);
    const ws1ChunksAtCommit = ws1.pushedChunks.length;
    expect(ws1ChunksAtCommit).toBeGreaterThan(0);
    // Wave 16B: next Scribe WS is pre-warmed immediately on turnEnded in parallel with commit()!
    expect(mockHandsFreeDeps.scribeInstances.length).toBeGreaterThanOrEqual(2);

    // Turn 2 starts IMMEDIATELY while ws1.commit() is still pending!
    pushFrames(Math.ceil(ONSET_MS / 32) + 4, 32, SPEECH_PROB, ONSET_RMS_FLOOR * 4);
    await flushMicrotasks(4);

    // Critical invariant: ws1 must receive ZERO chunks from Turn 2.
    expect(ws1.pushedChunks.length).toBe(ws1ChunksAtCommit);

    // Now Turn 1's commit resolves -> delivers transcript and closes ws1.
    ws1.resolveCommit("first turn question");
    await flushMicrotasks(12);

    expect(transcripts).toEqual(["first turn question"]);
    expect(ws1.closeCalls).toBe(1);
    expect(mockHandsFreeDeps.scribeInstances.length).toBeGreaterThanOrEqual(2);

    hook.unmount();
  });

  it("recovers automatically when a microphone/Bluetooth track emits ended and cleans up listeners on unmount", async () => {
    const trackEndedListeners = new Set<() => void>();
    const deviceChangeListeners = new Set<() => void>();
    let gumCalls = 0;

    Object.defineProperty(globalThis, "navigator", {
      value: {
        mediaDevices: {
          addEventListener: (_type: string, cb: () => void) => deviceChangeListeners.add(cb),
          removeEventListener: (_type: string, cb: () => void) => deviceChangeListeners.delete(cb),
          getUserMedia: vi.fn(async () => {
            gumCalls += 1;
            const track = {
              stop: vi.fn(),
              enabled: true,
              readyState: "live",
              addEventListener: (_type: string, cb: () => void) => trackEndedListeners.add(cb),
              removeEventListener: (_type: string, cb: () => void) => trackEndedListeners.delete(cb),
            };
            return {
              getTracks: () => [track],
              getAudioTracks: () => [track],
            };
          }),
        },
      },
      configurable: true,
    });

    const hook = mountHook(useHandsFree, {
      enabled: true,
      sessionId: "sess-bt-recover",
      locale: "en" as const,
      agentSpeaking: false,
      onTranscript: vi.fn(),
      onBargeIn: vi.fn(),
      onMissed: vi.fn(),
      onFailed: vi.fn(),
    });
    await flushMicrotasks(12);
    expect(gumCalls).toBe(1);
    expect(trackEndedListeners.size).toBe(1);
    expect(deviceChangeListeners.size).toBe(1);

    // Simulate Bluetooth headset disconnecting -> track emits "ended" -> debounced mic recovery re-acquires stream.
    for (const cb of [...trackEndedListeners]) cb();
    await vi.advanceTimersByTimeAsync(300);
    await flushMicrotasks(12);
    expect(gumCalls).toBe(2);

    hook.unmount();
    expect(trackEndedListeners.size).toBe(0);
    expect(deviceChangeListeners.size).toBe(0);
  });

  it("schedules automatic openScribe reconnect on idle onClose when enabled and visible, but not when hidden", async () => {
    const hook = mountHook(useHandsFree, {
      enabled: true,
      sessionId: "sess-reconnect",
      locale: "en" as const,
      agentSpeaking: false,
      onTranscript: vi.fn(),
      onBargeIn: vi.fn(),
      onMissed: vi.fn(),
      onFailed: vi.fn(),
    });
    await flushMicrotasks(12);
    expect(mockHandsFreeDeps.scribeInstances).toHaveLength(1);
    const ws1 = mockHandsFreeDeps.scribeInstances[0]!;

    // Simulate idle timeout close from server while visible.
    ws1.triggerExternalClose();
    expect(mockHandsFreeDeps.scribeInstances).toHaveLength(1);

    vi.advanceTimersByTime(SCRIBE_RECONNECT_DELAY_MS);
    await flushMicrotasks(12);
    expect(mockHandsFreeDeps.scribeInstances).toHaveLength(2);

    // Now hide the tab: visibilitychange closes ws2 and must NOT reconnect while hidden.
    visibilityState = "hidden";
    for (const cb of visibilityListeners) cb();
    await flushMicrotasks(6);
    vi.advanceTimersByTime(SCRIBE_RECONNECT_DELAY_MS * 10);
    await flushMicrotasks(6);
    expect(mockHandsFreeDeps.scribeInstances).toHaveLength(2);

    hook.unmount();
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// 4. SSE heartbeat cancel safety (apps/web/src/app/api/v1/talk/[sessionId]/turns/route.ts)
// ---------------------------------------------------------------------------------------------------------------------

describe("Wave 12A — POST /api/v1/talk/[sessionId]/turns SSE heartbeat cancel safety", () => {
  const SESSION_ID = "11111111-1111-4111-8111-111111111111";

  beforeEach(() => {
    vi.useFakeTimers();
    mockTurnRouteDeps.apiActor.mockReset();
    mockTurnRouteDeps.admitTalkTurn.mockReset();
    mockTurnRouteDeps.runTalkTurn.mockReset();

    mockTurnRouteDeps.apiActor.mockResolvedValue({ accountId: "acct-1" });
    mockTurnRouteDeps.admitTalkTurn.mockResolvedValue({});
  });

  it("clears the heartbeat interval on stream cancel and never throws when heartbeats or late events fire", async () => {
    let resolveTurn!: (view: unknown) => void;
    let capturedOnEvent: ((ev: { type: "line"; turnId: string; index: number; line: TalkLine }) => void) | undefined;
    mockTurnRouteDeps.runTalkTurn.mockImplementation(
      (_actor: unknown, _sessionId: unknown, _data: unknown, opts: { onEvent?: typeof capturedOnEvent }) => {
        capturedOnEvent = opts.onEvent;
        return new Promise((resolve) => {
          resolveTurn = resolve;
        });
      },
    );

    const clearIntervalSpy = vi.spyOn(globalThis, "clearInterval");

    const req = new Request(`http://localhost/api/v1/talk/${SESSION_ID}/turns`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        requestId: "22222222-2222-4222-8222-222222222222",
        text: "Tell me about summer",
        locale: "en",
      }),
    });

    const response = await postTalkTurn(req, {
      params: Promise.resolve({ sessionId: SESSION_ID }),
    } as Parameters<typeof postTalkTurn>[1]);

    expect(response.status).toBe(200);
    const reader = response.body!.getReader();
    const first = await reader.read();
    expect(first.done).toBe(false);

    // Client disconnects / aborts the SSE stream mid-turn.
    await reader.cancel();
    expect(clearIntervalSpy).toHaveBeenCalled();

    // Advancing past multiple heartbeat windows and emitting late turn events must never throw.
    expect(() => {
      vi.advanceTimersByTime(500);
      capturedOnEvent?.({ type: "line", turnId: "turn-1", index: 0, line: makeLine("SPEAK", "Late line") });
    }).not.toThrow();

    resolveTurn({
      turnId: "turn-1",
      outcome: "ANSWER",
      disclosure: "AI_REPRESENTATION",
      safety: "NONE",
      lines: [makeLine("SPEAK", "Late line")],
      suggestions: [],
    });
    await flushMicrotasks(8);
  });
});
