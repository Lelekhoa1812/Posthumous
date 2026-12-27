/**
 * User continuation: the listener paused, the turn was committed and an answer started, then they kept talking before
 * any of that answer was heard ("Tell me about your father." … "when he was in the war."). People treat that as one
 * turn, so the room asks the joined question instead of dropping the first half. Pure, so the room and its tests share
 * one rule. The superseded answer is cancelled, as a speculative reply is in cascaded voice agents.
 */

/** The longest gap, from the end of the committed speech to the start of the resumed speech, that still continues it. */
export const CONTINUATION_WINDOW_MS = 3000;

/** Mirrors the turn request's text limit (`TalkTurnRequestSchema`). */
export const CONTINUATION_MAX_CHARS = 500;

/** A spoken question that has been sent and whose answer the listener has not heard yet. */
export type OpenSpokenTurn = {
  requestId: string;
  text: string;
  /** Monotonic time of the last voiced frame of the committed speech. */
  speechEndMs: number;
};

export type ContinuationInput = {
  open: OpenSpokenTurn | null;
  /** The open turn's request is still the one in flight (not finished, failed or replaced). */
  inFlight: boolean;
  /** Any of the open turn's answer audio has played. Once heard, new speech is a new turn. */
  answerHeard: boolean;
  /** Monotonic time the resumed speech started, or null when it started before the open turn was sent. */
  resumedAtMs: number | null;
  text: string;
};

export type ContinuationDecision =
  | { merge: true; text: string; supersedes: string }
  | { merge: false };

/** Decides whether a new spoken transcript continues the open turn, and if so, the joined question to ask. */
export function continuationDecision(input: ContinuationInput): ContinuationDecision {
  const { open } = input;
  if (!open || !input.inFlight || input.answerHeard || input.resumedAtMs === null) return { merge: false };
  const gap = input.resumedAtMs - open.speechEndMs;
  if (gap < 0 || gap > CONTINUATION_WINDOW_MS) return { merge: false };
  const text = joinContinuation(open.text, input.text);
  if (!text) return { merge: false };
  return { merge: true, text, supersedes: open.requestId };
}

/**
 * Joins the two halves with one space. When the result is too long, the start of the first half is dropped at a word
 * boundary, so the resumed words (the newest) are always kept whole.
 */
export function joinContinuation(first: string, second: string, maxChars = CONTINUATION_MAX_CHARS): string {
  const a = first.trim().replace(/(\.\.\.|…)+$/u, "").trim();
  const b = second.trim();
  if (!a) return b.slice(0, maxChars);
  if (!b) return a.slice(-maxChars);
  const joined = `${a} ${b}`;
  if (joined.length <= maxChars) return joined;
  if (b.length >= maxChars) return b.slice(0, maxChars);
  const room = maxChars - b.length - 1;
  let head = a.slice(a.length - room);
  const space = head.indexOf(" ");
  if (space >= 0 && space < head.length - 1 && head.length < a.length) head = head.slice(space + 1);
  return `${head} ${b}`.slice(0, maxChars);
}

/** Onset delay before the endpointer reports speech (endpoint.ts ONSET_MS); the resumed pause began this much earlier. */
const ONSET_LAG_MS = 120;
/** Silence the endpointer waits before asking for a verdict (endpoint.ts CANDIDATE_MS). */
const CANDIDATE_WAIT_MS = 400;
/** Margin over the listener's measured pause, so the same pause is not cut again. */
export const PATIENCE_MARGIN_MS = 150;
/** Mirrors endpoint.ts MAX_COMMIT_PATIENCE_MS. */
export const PATIENCE_MAX_MS = 1000;
/** Each new spoken question that was not a continuation keeps this share of the patience. */
export const PATIENCE_DECAY = 0.85;
/** Patience under this is dropped to 0. */
const PATIENCE_FLOOR_MS = 50;
/** Counted early-cut and clean-turn decisions so the merge rate can be logged and the patience window tuned. */
export type MergeRateSnapshot = { totalDecisions: number; merges: number; mergeRate: number };

/** Running count of continuation decisions and merges, so the room can report how often resumed speech
 *  joined the open question instead of starting a new turn. Pure and bounded per session. */
let mergeTotal = 0;
let mergeCount = 0;

/** Records one continuation decision. Call from the talk room after continuationDecision. */
export function recordContinuationDecision(merged: boolean): void {
  mergeTotal += 1;
  if (merged) mergeCount += 1;
}

/** Returns the merge-rate snapshot since the start of this session. */
export function continuationMergeRate(): MergeRateSnapshot {
  return {
    totalDecisions: mergeTotal,
    merges: mergeCount,
    mergeRate: mergeTotal === 0 ? Number.NaN : mergeCount / mergeTotal,
  };
}
/**
 * Starting patience per room language. Vietnamese starts at 600 ms (owner decision 2026-12-09): on 757 VIVOS sentences
 * Smart Turn v3.2 could not tell a finished Vietnamese sentence from one cut at a pause (AUC 0.51, 73% early cuts at
 * 0.78; docs/quality/probes/smart-turn-vivos.json), so a complete verdict waits for about 1.0 s of silence there.
 */
export const BASE_PATIENCE_MS: Record<"en" | "vi", number> = { en: 0, vi: 600 };

export type PatienceEvent =
  /** The listener resumed after a turn was ended: resumeGapMs runs from the committed speech end to the resume. */
  | { kind: "early_cut"; resumeGapMs: number }
  /** A spoken question that did not continue the last one: the last end of turn was right. */
  | { kind: "clean_turn" };

/**
 * Adaptive end-of-turn patience. An early cut raises it to cover the pause the listener actually took (never lowers
 * it); a clean turn decays it, never below the room language's base. Pure and bounded, so one session's speaker cannot
 * push the wait past the cap.
 */
export function nextPatience(currentMs: number, event: PatienceEvent, baseMs = 0): number {
  const base = Number.isFinite(baseMs) ? Math.max(0, Math.min(PATIENCE_MAX_MS, baseMs)) : 0;
  const current = Number.isFinite(currentMs) ? Math.max(base, Math.min(PATIENCE_MAX_MS, currentMs)) : base;
  if (event.kind === "clean_turn") {
    const next = Math.round(current * PATIENCE_DECAY);
    return Math.max(base, next < PATIENCE_FLOOR_MS ? 0 : next);
  }
  if (!Number.isFinite(event.resumeGapMs) || event.resumeGapMs < 0) return current;
  const pauseMs = event.resumeGapMs - ONSET_LAG_MS;
  const needed = Math.max(0, Math.min(PATIENCE_MAX_MS, pauseMs - CANDIDATE_WAIT_MS + PATIENCE_MARGIN_MS));
  return Math.max(current, Math.round(needed));
}
