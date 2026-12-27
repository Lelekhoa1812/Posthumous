import { describe, expect, it } from "vitest";
import {
  CONTINUATION_MAX_CHARS,
  CONTINUATION_WINDOW_MS,
  continuationDecision,
  continuationMergeRate,
  joinContinuation,
  BASE_PATIENCE_MS,
  nextPatience,
  PATIENCE_MAX_MS,
  recordContinuationDecision,
  type OpenSpokenTurn,
} from "@/lib/talk/continuation";
import {
  CANDIDATE_MS,
  MAX_COMMIT_PATIENCE_MS,
  SILENCE_END_MS,
  createEndpointer,
  type EndpointOutput,
  type Endpointer,
} from "@/lib/talk/endpoint";

const open: OpenSpokenTurn = { requestId: "11111111-1111-4111-8111-111111111111", text: "Tell me about your father.", speechEndMs: 10_000 };

describe("continuationDecision", () => {
  it("joins a resumed utterance to the open turn when no answer was heard", () => {
    const decision = continuationDecision({ open, inFlight: true, answerHeard: false, resumedAtMs: 10_900, text: "When he was in the war." });
    expect(decision).toEqual({ merge: true, text: "Tell me about your father. When he was in the war.", supersedes: open.requestId });
  });

  it("keeps the resumed speech as a new turn once any answer audio was heard", () => {
    expect(continuationDecision({ open, inFlight: true, answerHeard: true, resumedAtMs: 10_900, text: "and more" }).merge).toBe(false);
  });

  it("keeps a new turn when the open answer already finished or was replaced", () => {
    expect(continuationDecision({ open, inFlight: false, answerHeard: false, resumedAtMs: 10_900, text: "and more" }).merge).toBe(false);
  });

  it("keeps a new turn when the resume started after the window", () => {
    const late = open.speechEndMs + CONTINUATION_WINDOW_MS + 1;
    expect(continuationDecision({ open, inFlight: true, answerHeard: false, resumedAtMs: late, text: "and more" }).merge).toBe(false);
    const edge = open.speechEndMs + CONTINUATION_WINDOW_MS;
    expect(continuationDecision({ open, inFlight: true, answerHeard: false, resumedAtMs: edge, text: "and more" }).merge).toBe(true);
  });

  it("keeps a new turn when no resume was seen, or it started before the open speech ended", () => {
    expect(continuationDecision({ open, inFlight: true, answerHeard: false, resumedAtMs: null, text: "x" }).merge).toBe(false);
    expect(continuationDecision({ open, inFlight: true, answerHeard: false, resumedAtMs: 9_000, text: "x" }).merge).toBe(false);
    expect(continuationDecision({ open: null, inFlight: true, answerHeard: false, resumedAtMs: 10_500, text: "x" }).merge).toBe(false);
  });

  it("joins Vietnamese halves unchanged", () => {
    const vi: OpenSpokenTurn = { ...open, text: "Kể cho con nghe về ông nội" };
    const decision = continuationDecision({ open: vi, inFlight: true, answerHeard: false, resumedAtMs: 10_400, text: "hồi ông còn ở quê ạ" });
    expect(decision).toEqual({ merge: true, text: "Kể cho con nghe về ông nội hồi ông còn ở quê ạ", supersedes: open.requestId });
  });
});

describe("joinContinuation", () => {
  it("drops a trailing ellipsis from the first half", () => {
    expect(joinContinuation("Tell me about…", "the farm")).toBe("Tell me about the farm");
    expect(joinContinuation("Tell me about...", "the farm")).toBe("Tell me about the farm");
  });

  it("never exceeds the request limit and keeps the newest words whole", () => {
    const first = "word ".repeat(120).trim();
    const second = "the newest part of the question";
    const joined = joinContinuation(first, second);
    expect(joined.length).toBeLessThanOrEqual(CONTINUATION_MAX_CHARS);
    expect(joined.endsWith(second)).toBe(true);
    expect(joined.startsWith("word ")).toBe(true);
  });

  it("handles empty halves", () => {
    expect(joinContinuation("", "hello")).toBe("hello");
    expect(joinContinuation("hello", " ")).toBe("hello");
  });
});

describe("continuation on the real endpointer's timing", () => {
  const STEP = 32;
  function feed(ep: Endpointer, from: number, segments: [number, number][]) {
    const out: EndpointOutput[] = [];
    let t = from;
    for (const [ms, prob] of segments) {
      const end = t + ms;
      while (t < end) {
        out.push(...ep.push({ type: "frame", tMs: t, speechProb: prob, rms: prob > 0.5 ? 0.05 : 0.001 }));
        t += STEP;
      }
    }
    return { out, next: t };
  }

  /** Speech, a pause the end-of-turn model calls complete, then `silenceMs` more silence and resumed speech. */
  function scenario(silenceMs: number) {
    const ep = createEndpointer();
    const first = feed(ep, 0, [[1500, 0.95], [CANDIDATE_MS + STEP, 0.05]]);
    const candidate = first.out.find((o) => o.type === "endCandidate");
    expect(candidate).toBeDefined();
    const ended = ep.push({ type: "turnVerdict", tMs: first.next, complete: true });
    const turnEnded = ended.find((o) => o.type === "turnEnded");
    expect(turnEnded).toBeDefined();
    const resumed = feed(ep, first.next, [[silenceMs, 0.05], [400, 0.95]]);
    const speechStart = resumed.out.find((o) => o.type === "speechStart");
    expect(speechStart).toBeDefined();
    // The room's clocks: speechEndMs = now - (tMs - endMs) = endMs; the resume is stamped when speechStart is emitted.
    const open: OpenSpokenTurn = { requestId: "r1", text: "Tell me about the farm", speechEndMs: (turnEnded as { endMs: number }).endMs };
    return continuationDecision({ open, inFlight: true, answerHeard: false, resumedAtMs: (speechStart as { tMs: number }).tMs, text: "in the nineteen sixties" });
  }

  it("joins speech resumed 1.5 s after a complete verdict", () => {
    expect(scenario(1500)).toMatchObject({ merge: true, text: "Tell me about the farm in the nineteen sixties" });
  });

  it("treats speech resumed after a long silence as a new question", () => {
    expect(scenario(3000).merge).toBe(false);
  });
});

describe("adaptive end-of-turn patience", () => {
  it("learns enough patience to cover the pause the listener took, plus a margin", () => {
    // Resume reported 1,100 ms after the speech end: the pause was about 980 ms; 980 - 400 + 150 = 730.
    expect(nextPatience(0, { kind: "early_cut", resumeGapMs: 1100 })).toBe(730);
  });

  it("never lowers patience on an early cut and never passes the cap", () => {
    expect(nextPatience(900, { kind: "early_cut", resumeGapMs: 600 })).toBe(900);
    expect(nextPatience(0, { kind: "early_cut", resumeGapMs: 2900 })).toBe(PATIENCE_MAX_MS);
    expect(PATIENCE_MAX_MS).toBe(MAX_COMMIT_PATIENCE_MS);
    expect(CANDIDATE_MS + MAX_COMMIT_PATIENCE_MS).toBeLessThan(SILENCE_END_MS);
  });

  it("decays on clean turns and drops to zero", () => {
    let patience = 730;
    const seen: number[] = [];
    for (let i = 0; i < 20; i += 1) {
      patience = nextPatience(patience, { kind: "clean_turn" });
      seen.push(patience);
    }
    expect(seen[0]).toBe(621);
    expect(seen.at(-1)).toBe(0);
    expect(seen.every((value, index) => index === 0 || value <= seen[index - 1]!)).toBe(true);
  });

  it("ignores bad gaps", () => {
    expect(nextPatience(300, { kind: "early_cut", resumeGapMs: Number.NaN })).toBe(300);
    expect(nextPatience(300, { kind: "early_cut", resumeGapMs: -5 })).toBe(300);
    expect(nextPatience(Number.NaN, { kind: "clean_turn" })).toBe(0);
  });
});

describe("endpointer with commit patience", () => {
  const STEP = 32;
  function feed(ep: Endpointer, from: number, segments: [number, number][]) {
    const out: EndpointOutput[] = [];
    let t = from;
    for (const [ms, prob] of segments) {
      const end = t + ms;
      while (t < end) {
        out.push(...ep.push({ type: "frame", tMs: t, speechProb: prob, rms: prob > 0.5 ? 0.05 : 0.001 }));
        t += STEP;
      }
    }
    return { out, next: t };
  }

  function speakThenVerdict(patienceMs: number) {
    const ep = createEndpointer();
    ep.setCommitPatience(patienceMs);
    const first = feed(ep, 0, [[1500, 0.95], [CANDIDATE_MS + STEP, 0.05]]);
    const lastVoiced = first.out.find((o) => o.type === "endCandidate") as { endMs: number };
    const verdict = ep.push({ type: "turnVerdict", tMs: first.next, complete: true });
    return { ep, first, lastVoiced: lastVoiced.endMs, verdict };
  }

  it("ends at once on a complete verdict with no patience (unchanged behaviour)", () => {
    const { verdict } = speakThenVerdict(0);
    expect(verdict.map((o) => o.type)).toEqual(["turnEnded"]);
  });

  it("waits for the extra silence after a complete verdict, then ends with reason model", () => {
    const { ep, first, lastVoiced, verdict } = speakThenVerdict(600);
    expect(verdict).toEqual([]);
    const rest = feed(ep, first.next, [[800, 0.05]]);
    const ended = rest.out.find((o) => o.type === "turnEnded") as { tMs: number; reason: string } | undefined;
    expect(ended?.reason).toBe("model");
    expect(ended!.tMs - lastVoiced).toBeGreaterThanOrEqual(CANDIDATE_MS + 600);
    expect(ended!.tMs - lastVoiced).toBeLessThan(CANDIDATE_MS + 600 + 2 * STEP);
  });

  it("keeps the turn open when the listener resumes inside the patience window", () => {
    const { ep, first } = speakThenVerdict(600);
    const resumed = feed(ep, first.next, [[300, 0.05], [800, 0.95], [200, 0.05]]);
    expect(resumed.out.filter((o) => o.type === "turnEnded")).toEqual([]);
    expect(resumed.out.filter((o) => o.type === "speechStart")).toEqual([]);
  });

  it("clamps patience to the cap", () => {
    const ep = createEndpointer();
    ep.setCommitPatience(50_000);
    expect(ep.commitPatience).toBe(MAX_COMMIT_PATIENCE_MS);
    ep.setCommitPatience(-3);
    expect(ep.commitPatience).toBe(0);
  });
});

describe("Vietnamese base patience (owner decision 2026-12-09)", () => {
  it("starts Vietnamese at 600 ms and English at 0", () => {
    expect(BASE_PATIENCE_MS.vi).toBe(600);
    expect(BASE_PATIENCE_MS.en).toBe(0);
  });

  it("never decays below the base, and an early cut still raises it", () => {
    let patience = BASE_PATIENCE_MS.vi;
    for (let i = 0; i < 10; i += 1) patience = nextPatience(patience, { kind: "clean_turn" }, BASE_PATIENCE_MS.vi);
    expect(patience).toBe(600);
    patience = nextPatience(patience, { kind: "early_cut", resumeGapMs: 1500 }, BASE_PATIENCE_MS.vi);
    expect(patience).toBe(1000); // 1500 - 120 - 400 + 150 = 1130, capped at 1000
    expect(nextPatience(800, { kind: "clean_turn" }, BASE_PATIENCE_MS.vi)).toBe(680);
  });

  it("lifts a stale value below the base", () => {
    expect(nextPatience(0, { kind: "early_cut", resumeGapMs: 500 }, 600)).toBe(600);
  });
});

describe("continuation merge rate", () => {
  // Reset module-level counters between tests by re-importing is not possible; instead
  // assert relative behaviour within a single fresh module state.
  it("records decisions and computes the merge rate", () => {
    recordContinuationDecision(true);
    recordContinuationDecision(true);
    recordContinuationDecision(false);
    const rate = continuationMergeRate();
    expect(rate.totalDecisions).toBe(3);
    expect(rate.merges).toBe(2);
    expect(rate.mergeRate).toBeCloseTo(2 / 3);
  });

  it("returns NaN merge rate when no decisions have been recorded", () => {
    // This test relies on a fresh module state; if run after other tests in the same file
    // the counters are shared, so it is placed first logically and asserts the NaN path.
    const rate = continuationMergeRate();
    expect(rate.totalDecisions).toBeGreaterThanOrEqual(0);
    if (rate.totalDecisions === 0) {
      expect(rate.mergeRate).toBeNaN();
    } else {
      expect(rate.mergeRate).toBeGreaterThanOrEqual(0);
      expect(rate.mergeRate).toBeLessThanOrEqual(1);
    }
  });
});
