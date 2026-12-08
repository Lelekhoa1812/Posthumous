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
