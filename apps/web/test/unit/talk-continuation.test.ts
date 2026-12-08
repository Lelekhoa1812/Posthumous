import { describe, expect, it } from "vitest";
import {
  CONTINUATION_MAX_CHARS,
  CONTINUATION_WINDOW_MS,
  continuationDecision,
  joinContinuation,
  type OpenSpokenTurn,
} from "@/lib/talk/continuation";
import { CANDIDATE_MS, createEndpointer, type EndpointOutput, type Endpointer } from "@/lib/talk/endpoint";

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
