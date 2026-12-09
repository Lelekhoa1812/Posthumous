import { describe, expect, it } from "vitest";
import {
  BACKCHANNEL_IGNORED_MIN,
  BARGE_IN_DETECTED_MIN,
  BARGE_IN_REACTION_MAX_MS,
  EOT_P50_MAX_MS,
  EOT_P95_MAX_MS,
  FALSE_CUT_RATE_MAX,
  HESITANT_TOLERANCE_MS,
  HESITATION_SURVIVAL_MIN,
  LATE_END_RATE_MAX,
  LATE_END_TARGET_MS,
  NOISE_FALSE_START_MAX,
  VERDICT_EOT_P50_MAX_MS,
  VERDICT_EOT_P95_MAX_MS,
  VERDICT_LATE_END_TARGET_MS,
  FRAME_MS,
  percentile,
  summariseRuns,
  falseCutCount,
  eotLatencyMs,
  bargeInReactionMs,
  type ScenarioRun,
} from "../../src/lib/talk/conversation-metrics";
import { SCENARIOS, hesitantPauses, runScenario } from "./conversation-scenarios";
import { SILENCE_END_MS, HESITANT_END_MS } from "../../src/lib/talk/endpoint";

const fallbackRuns = SCENARIOS.map((s) => runScenario(s, { judge: false }));
const verdictRuns = SCENARIOS.map((s) => runScenario(s, { judge: true }));
const suiteFallback = fallbackRuns.filter((r) => r.category !== "known-gap");

function byId(runs: ScenarioRun[], id: string): ScenarioRun {
  const run = runs.find((r) => r.id === id);
  if (!run) throw new Error(`no run ${id}`);
  return run;
}

describe("percentile", () => {
  it("uses nearest rank and returns NaN for an empty list", () => {
    expect(percentile([10, 20, 30, 40], 50)).toBe(20);
    expect(percentile([10, 20, 30, 40], 95)).toBe(40);
    expect(percentile([5], 95)).toBe(5);
    expect(Number.isNaN(percentile([], 50))).toBe(true);
  });
});

describe("fallback suite (no end-of-turn verdict)", () => {
  const m = summariseRuns(suiteFallback, LATE_END_TARGET_MS);

  it("has the runs it claims to measure", () => {
    expect(m.utteranceRuns).toBeGreaterThanOrEqual(8);
    expect(m.bargeIn.runs).toBe(2);
    expect(m.backchannel.runs).toBe(2);
    expect(m.noise.runs).toBe(2);
    expect(m.hesitation.runs).toBe(3);
  });

  it("end-of-turn latency: p50 and p95 within the fixed windows", () => {
    expect(m.eot.p50Ms).toBeLessThanOrEqual(EOT_P50_MAX_MS);
    expect(m.eot.p95Ms).toBeLessThanOrEqual(EOT_P95_MAX_MS);
  });

  it("false-cut rate is at or below FALSE_CUT_RATE_MAX on the scripted suite", () => {
    expect(m.falseCutRate).toBeLessThanOrEqual(FALSE_CUT_RATE_MAX);
  });

  it("late-end rate is at or below LATE_END_RATE_MAX", () => {
    expect(m.lateEndRate).toBeLessThanOrEqual(LATE_END_RATE_MAX);
  });

  it("barge-in: every real interruption is detected, and within BARGE_IN_REACTION_MAX_MS", () => {
    expect(m.bargeIn.detectedRate).toBeGreaterThanOrEqual(BARGE_IN_DETECTED_MIN);
    expect(m.bargeIn.reactionMaxMs).toBeLessThanOrEqual(BARGE_IN_REACTION_MAX_MS);
  });

  it("backchannels: every one is ignored (no bargeIn, no turn)", () => {
    expect(m.backchannel.ignoredRate).toBeGreaterThanOrEqual(BACKCHANNEL_IGNORED_MIN);
  });

  it("noise: no false starts", () => {
    expect(m.noise.falseStartRate).toBeLessThanOrEqual(NOISE_FALSE_START_MAX);
  });

  it("hesitation tolerance: every hesitant pause up to HESITANT_TOLERANCE_MS keeps the turn open", () => {
    for (const s of SCENARIOS.filter((x) => x.category === "hesitation")) {
      for (const ms of hesitantPauses(s)) expect(ms).toBeLessThanOrEqual(HESITANT_TOLERANCE_MS);
    }
    expect(m.hesitation.survivedRate).toBeGreaterThanOrEqual(HESITATION_SURVIVAL_MIN);
  });
});

describe("verdict path (scripted judge answers each endCandidate)", () => {
  const m = summariseRuns(verdictRuns, VERDICT_LATE_END_TARGET_MS);

  it("end-of-turn latency: p50 and p95 within the verdict budget", () => {
    expect(m.eot.p50Ms).toBeLessThanOrEqual(VERDICT_EOT_P50_MAX_MS);
    expect(m.eot.p95Ms).toBeLessThanOrEqual(VERDICT_EOT_P95_MAX_MS);
  });

  it("does not cut a turn with more to say, including the long silent pause the fallback cuts", () => {
    expect(m.falseCutRate).toBeLessThanOrEqual(FALSE_CUT_RATE_MAX);
  });

  it("late-end rate against the verdict target is at or below LATE_END_RATE_MAX", () => {
    expect(m.lateEndRate).toBeLessThanOrEqual(LATE_END_RATE_MAX);
  });

  it("hesitation, barge-in and backchannel behaviour still meets the thresholds", () => {
    expect(m.hesitation.survivedRate).toBeGreaterThanOrEqual(HESITATION_SURVIVAL_MIN);
    expect(m.bargeIn.detectedRate).toBeGreaterThanOrEqual(BARGE_IN_DETECTED_MIN);
    expect(m.backchannel.ignoredRate).toBeGreaterThanOrEqual(BACKCHANNEL_IGNORED_MIN);
  });
});

describe("known gap: silent mid-thought pause without a verdict", () => {
  // Documented, not averaged into the suite. A silent pause longer than SILENCE_END_MS ends the turn without a verdict.
  // The verdict path holds it open. See docs/quality/conversation-eval.md.
  const gap = byId(fallbackRuns, "reminiscing-long-silent-pause");

  it("is cut on the fallback path (the gap is present)", () => {
    expect(falseCutCount(gap)).toBe(1);
    expect(gap.frames.length).toBeGreaterThan(0);
  });

  it("is held open on the verdict path (the gap is closed by the judge)", () => {
    const held = byId(verdictRuns, "reminiscing-long-silent-pause");
    expect(falseCutCount(held)).toBe(0);
    expect(eotLatencyMs(held)).toBeLessThanOrEqual(VERDICT_EOT_P95_MAX_MS);
  });
});

describe("metric helpers on hand-built runs", () => {
  it("reads end-of-turn latency and reaction from the outputs", () => {
    const run: ScenarioRun = {
      id: "hand",
      category: "barge-in",
      withVerdict: false,
      frames: [
        { tMs: 0, speechProb: 0.05, truth: "silence" },
        { tMs: 32, speechProb: 0.95, truth: "interrupt" },
        { tMs: 64, speechProb: 0.95, truth: "interrupt" },
      ],
      outputs: [
        { type: "bargeIn", tMs: 352, startMs: 32, agentPositionMs: 352 },
        { type: "turnEnded", tMs: 1900, startMs: 32, endMs: 64, speechMs: 32, reason: "silence" },
      ],
    };
    expect(bargeInReactionMs(run)).toBe(320);
    expect(eotLatencyMs(run)).toBe(1836);
    expect(FRAME_MS).toBe(32);
  });
});

describe("threshold constants", () => {
  it("are consistent with the endpointer's fixed windows", () => {
    expect(EOT_P50_MAX_MS).toBeGreaterThanOrEqual(SILENCE_END_MS);
    expect(EOT_P95_MAX_MS).toBeGreaterThanOrEqual(HESITANT_END_MS);
    expect(HESITANT_TOLERANCE_MS).toBeLessThan(HESITANT_END_MS);
  });
});

describe("first-audio budget (measurement target)", () => {
  it("passes at or below the p50 and p95 budgets and fails above them", async () => {
    const { firstAudioBudget, FIRST_AUDIO_P50_BUDGET_MS, FIRST_AUDIO_P95_BUDGET_MS } = await import(
      "../../src/lib/talk/conversation-metrics"
    );
    expect(firstAudioBudget({ p50Ms: FIRST_AUDIO_P50_BUDGET_MS, p95Ms: FIRST_AUDIO_P95_BUDGET_MS })).toEqual({ p50: "pass", p95: "pass" });
    expect(firstAudioBudget({ p50Ms: FIRST_AUDIO_P50_BUDGET_MS + 1, p95Ms: FIRST_AUDIO_P95_BUDGET_MS + 1 })).toEqual({ p50: "fail", p95: "fail" });
  });

  it("reports no_data when the distribution is empty", async () => {
    const { firstAudioBudget } = await import("../../src/lib/talk/conversation-metrics");
    expect(firstAudioBudget({ p50Ms: null, p95Ms: null })).toEqual({ p50: "no_data", p95: "no_data" });
  });
});

describe("pause-time prefetch and speculative plan outcomes (C-G14)", () => {
  it("counts a warm hit, a cold miss and a reused plan, without any content", async () => {
    const { ConversationMetricsTracker } = await import("../../src/lib/talk/conversation-metrics");
    const tracker = new ConversationMetricsTracker();
    tracker.recordPrefetchDispatch();
    const first = tracker.beginTurn({ locale: "en", speechEndMs: 0, sttCommitMs: 10 });
    tracker.recordPrefetchOutcome(true, first);
    tracker.recordSpeculativePlanHit();
    tracker.recordPrefetchDispatch();
    const second = tracker.beginTurn({ locale: "en", speechEndMs: 100, sttCommitMs: 110 });
    tracker.recordPrefetchOutcome(false, second);
    const snapshot = tracker.snapshot();
    expect(snapshot.prefetch).toMatchObject({ dispatchedCount: 2, hitCount: 1, missCount: 1, hitRate: 0.5 });
    expect(snapshot.turnTaking.speculativePlanHitCount).toBe(1);
  });
});
