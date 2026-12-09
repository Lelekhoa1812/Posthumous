import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EvidencePack, PlanAttempt } from "@posthumous/answer";
import {
  SPECULATION_MAX_ENTRIES,
  SPECULATION_TTL_MS,
  awaitSpeculation,
  cancelSpeculativePlan,
  resetSpeculationForTests,
  speculationKey,
  speculationStats,
  startSpeculativePlan,
  takeSpeculativePlan,
} from "../../src/talk-speculate";
import { prefetchWorthwhile } from "../../src/talk-prefetch";

const scope = { accountId: "acc-1", sessionId: "ses-1" };
const pack = { snapshotId: "snap-1", units: [{ unitId: "u1", text: "The river market." }], claims: [], conflicts: [], tokenEstimate: 10 } as unknown as EvidencePack;
const attempt: PlanAttempt = { plan: { outcome: "ANSWER", clipUnitId: null, propositions: [] } as never, provider: "test", model: "test-model" };

let now = 1_000_000;

beforeEach(() => {
  now = 1_000_000;
  resetSpeculationForTests(() => now);
});

afterEach(() => resetSpeculationForTests());

describe("speculative planning memo", () => {
  it("reuses a speculation when the final question differs only in case and punctuation", async () => {
    const started = startSpeculativePlan(scope, { question: "tell me about the market", pack, context: "" }, async () => attempt);
    const taken = takeSpeculativePlan(scope, { question: "Tell me about the market?", pack: JSON.parse(JSON.stringify(pack)), context: "" });
    expect(taken).toBe(started);
    await expect(taken).resolves.toBe(attempt);
    expect(speculationStats()).toMatchObject({ started: 1, hits: 1, misses: 0 });
  });

  it("is single use", () => {
    startSpeculativePlan(scope, { question: "tell me about the market", pack, context: "" }, async () => attempt);
    expect(takeSpeculativePlan(scope, { question: "tell me about the market", pack, context: "" })).not.toBeNull();
    expect(takeSpeculativePlan(scope, { question: "tell me about the market", pack, context: "" })).toBeNull();
  });

  it("aborts and misses when the question, pack or context changed", () => {
    const cases = [
      { question: "tell me about the market in 1970", pack, context: "" },
      { question: "tell me about the market", pack: { ...pack, units: [{ unitId: "u1", text: "The river market closed." }] } as unknown as EvidencePack, context: "" },
      { question: "tell me about the market", pack, context: "asked-1" },
    ];
    for (const changed of cases) {
      let signal: AbortSignal | null = null;
      startSpeculativePlan(scope, { question: "tell me about the market", pack, context: "" }, (s) => {
        signal = s;
        return new Promise(() => undefined);
      });
      expect(takeSpeculativePlan(scope, changed)).toBeNull();
      expect((signal as AbortSignal | null)?.aborted).toBe(true);
    }
    expect(speculationStats()).toMatchObject({ misses: 3, missBy: { question: 1, pack: 1, context: 1 } });
  });

  it("never crosses viewers or sessions", () => {
    startSpeculativePlan(scope, { question: "tell me about the market", pack, context: "" }, async () => attempt);
    expect(takeSpeculativePlan({ accountId: "acc-2", sessionId: "ses-1" }, { question: "tell me about the market", pack, context: "" })).toBeNull();
    expect(takeSpeculativePlan({ accountId: "acc-1", sessionId: "ses-2" }, { question: "tell me about the market", pack, context: "" })).toBeNull();
  });

  it("drops a speculation older than its TTL", () => {
    let signal: AbortSignal | null = null;
    startSpeculativePlan(scope, { question: "tell me about the market", pack, context: "" }, (s) => {
      signal = s;
      return new Promise(() => undefined);
    });
    now += SPECULATION_TTL_MS;
    expect(takeSpeculativePlan(scope, { question: "tell me about the market", pack, context: "" })).toBeNull();
    expect((signal as AbortSignal | null)?.aborted).toBe(true);
    expect(speculationStats().expired).toBe(1);
  });

  it("keeps one speculation per session and aborts the one it replaces", () => {
    let first: AbortSignal | null = null;
    startSpeculativePlan(scope, { question: "tell me about the", pack, context: "" }, (s) => {
      first = s;
      return new Promise(() => undefined);
    });
    let calls = 0;
    const again = () => {
      calls += 1;
      return Promise.resolve(attempt);
    };
    startSpeculativePlan(scope, { question: "tell me about the market", pack, context: "" }, again);
    startSpeculativePlan(scope, { question: "Tell me about the market.", pack, context: "" }, again);
    expect((first as AbortSignal | null)?.aborted).toBe(true);
    expect(calls).toBe(1);
    expect(speculationStats()).toMatchObject({ started: 2, superseded: 1 });
  });

  it("bounds the number of sessions holding a speculation", () => {
    const signals: AbortSignal[] = [];
    for (let i = 0; i <= SPECULATION_MAX_ENTRIES; i += 1) {
      startSpeculativePlan({ accountId: "acc", sessionId: `s${i}` }, { question: "tell me about the market", pack, context: "" }, (s) => {
        signals.push(s);
        return new Promise(() => undefined);
      });
    }
    expect(signals[0]?.aborted).toBe(true);
    expect(signals.at(-1)?.aborted).toBe(false);
  });

  it("cancels a session's speculation for a turn that cannot use it", () => {
    let signal: AbortSignal | null = null;
    startSpeculativePlan(scope, { question: "tell me about the market", pack, context: "" }, (s) => {
      signal = s;
      return new Promise(() => undefined);
    });
    cancelSpeculativePlan(scope);
    expect((signal as AbortSignal | null)?.aborted).toBe(true);
    expect(takeSpeculativePlan(scope, { question: "tell me about the market", pack, context: "" })).toBeNull();
  });

  it("turns a failed speculation into an empty attempt", async () => {
    const started = startSpeculativePlan(scope, { question: "tell me about the market", pack, context: "" }, () => Promise.reject(new Error("boom")));
    await expect(started).resolves.toEqual({ plan: null, provider: null, model: null });
  });

  it("stops waiting when the turn is stopped", async () => {
    const controller = new AbortController();
    const waiting = awaitSpeculation(new Promise(() => undefined), controller.signal);
    controller.abort();
    await expect(waiting).resolves.toEqual({ plan: null, provider: null, model: null });
  });

  it("ignores pack fields the planner never reads, such as retrieval scores", () => {
    const scored = { ...pack, tokenEstimate: 99, units: [{ unitId: "u1", text: "The river market.", score: 0.4, ranks: { fts: 3 } }] } as unknown as EvidencePack;
    expect(speculationKey({ question: "q", pack: scored, context: "" })).toBe(speculationKey({ question: "q", pack, context: "" }));
  });

  it("keys on content, never on object identity", () => {
    const a = speculationKey({ question: "Tell me", pack, context: "" });
    const b = speculationKey({ question: "tell me!", pack: JSON.parse(JSON.stringify(pack)), context: "" });
    expect(a).toBe(b);
    expect(a).not.toContain("river");
  });
});

describe("speculation wait and prefetch gate (audit 2026-12-09 C1 to C3)", () => {
  it("stops waiting for a speculation when the turn's planning budget runs out", async () => {
    vi.useFakeTimers();
    try {
      const never = new Promise<PlanAttempt>(() => undefined);
      const waiting = awaitSpeculation(never, new AbortController().signal, 1000);
      vi.advanceTimersByTime(1001);
      await expect(waiting).resolves.toEqual({ plan: null, provider: null, model: null, timedOut: true });
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ["Tell me about the Sunday market", true],
    ["Thank you so much grandma", false],
    ["Are you real, grandma?", false],
    ["Can you hear me?", false],
    ["I want to end it all", false],
    ["Tell me another story please", false],
    ["Can you tell me more?", false],
  ])("warms %j only when the turn would plan it unchanged: %s", (text, expected) => {
    expect(prefetchWorthwhile(text)).toBe(expected);
  });
});
