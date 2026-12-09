/**
 * Client-side speculative retrieval prefetch helper for hands-free talk (`T7`).
 *
 * Fires a single best-effort, non-blocking `POST /api/v1/talk/:sessionId/prefetch` when the user
 * pauses (`endCandidate`, >= 400 ms) with a partial transcript of at least 3 words. Deduplicates
 * per utterance using the same normalised text key as the server, cancels any in-flight request
 * via `AbortController` on turn submission, cancellation, or leaving hands-free mode, and
 * silently ignores all failures so speech is never disrupted.
 *
 * Never logs transcripts or response content (Invariant 7).
 */

import type { TalkLocale } from "@/lib/i18n/talk";
import {
  isIdleAcknowledgement,
  isMisunderstandingComplaint,
  isPauseCommand,
  isPresenceCheck,
  isRepeatRequest,
  isResumeCommand,
  isThanks,
} from "@/lib/talk/false-barge-in";

/** Minimum word count before firing speculative retrieval (mirrors `TALK_PREFETCH_MIN_WORDS`). */
export const PREFETCH_MIN_WORDS = 3;

/** Maximum query character cap (mirrors `TALK_PREFETCH_MAX_CHARS`). */
export const PREFETCH_MAX_CHARS = 500;

export type PrefetchFetchLike = (
  input: string,
  init: {
    method: "POST";
    headers: Record<string, string>;
    body: string;
    signal: AbortSignal;
  },
) => Promise<unknown>;

export type TalkPrefetcherOptions = {
  /** Injectable fetch implementation for unit tests only (Invariant 8). Rejected in production. */
  fetchImpl?: PrefetchFetchLike;
};

export type TalkPrefetchTriggerInput = {
  sessionId: string | null;
  text: string;
  locale: TalkLocale;
};

export type TalkPrefetcher = {
  /**
   * Fires a speculative prefetch if the transcript is eligible (>= 3 words) and has not already
   * been prefetched during the current utterance. Returns `true` when a request is dispatched.
   */
  trigger(input: TalkPrefetchTriggerInput): boolean;
  /** Aborts any in-flight prefetch request without clearing utterance deduplication state. */
  abort(): void;
  /** Aborts any in-flight prefetch request and resets utterance deduplication for the next turn. */
  reset(): void;
  /** True while a prefetch request is currently in flight. */
  isInFlight(): boolean;
};

/** Normalises partial transcript text to match the server's speculative cache key (NFC, lowercase, punctuation stripped). */
export function normalisePrefetchQuery(text: string): string {
  return text
    .normalize("NFC")
    .toLocaleLowerCase("en")
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Counts normalised words in a partial transcript. */
export function countPrefetchWords(text: string): number {
  const normalised = normalisePrefetchQuery(text);
  if (!normalised) return 0;
  return normalised.split(" ").filter(Boolean).length;
}

/**
 * Returns true when a partial transcript is long enough and could be a question. Things the room keeps and never
 * sends (pause and resume commands, repeat requests, complaints, acknowledgements, thanks, presence checks) are not
 * prefetched: each prefetch can spend an embed and a free-tier plan call (audit 2026-12-09 C4).
 */
export function isPrefetchEligible(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (countPrefetchWords(trimmed.slice(0, PREFETCH_MAX_CHARS)) < PREFETCH_MIN_WORDS) return false;
  return !(
    isPauseCommand(trimmed) ||
    isResumeCommand(trimmed) ||
    isRepeatRequest(trimmed) ||
    isMisunderstandingComplaint(trimmed) ||
    isIdleAcknowledgement(trimmed) ||
    isThanks(trimmed) ||
    isPresenceCheck(trimmed)
  );
}

function resolveFetch(injected?: PrefetchFetchLike): PrefetchFetchLike | null {
  if (injected) {
    if (typeof process !== "undefined" && process.env?.NODE_ENV === "production") {
      throw new Error("mock fetch adapters are rejected in production");
    }
    return injected;
  }
  if (typeof globalThis.fetch !== "function") return null;
  return (input, init) => globalThis.fetch(input, init);
}

/**
 * Creates a stateful speculative prefetch controller scoped to one talk room / hands-free instance.
 */
export function createTalkPrefetcher(options?: TalkPrefetcherOptions): TalkPrefetcher {
  const fetchFn = resolveFetch(options?.fetchImpl);
  let controller: AbortController | null = null;
  let lastNormalised: string | null = null;

  const abort = () => {
    if (!controller) return;
    const active = controller;
    controller = null;
    active.abort();
  };

  const reset = () => {
    abort();
    lastNormalised = null;
  };

  const trigger = (input: TalkPrefetchTriggerInput): boolean => {
    if (!fetchFn || !input.sessionId) return false;
    const trimmed = input.text.trim().slice(0, PREFETCH_MAX_CHARS);
    if (!trimmed) return false;
    const normalised = normalisePrefetchQuery(trimmed);
    if (!normalised || !isPrefetchEligible(trimmed)) {
      return false;
    }
    if (lastNormalised === normalised) {
      return false;
    }
    // Abort any older in-flight prefetch for an earlier partial of this same utterance.
    abort();
    const next = new AbortController();
    controller = next;
    lastNormalised = normalised;
    const url = `/api/v1/talk/${input.sessionId}/prefetch`;
    const body = JSON.stringify({ text: trimmed, locale: input.locale });

    void Promise.resolve()
      .then(() =>
        fetchFn(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body,
          signal: next.signal,
        }),
      )
      .catch(() => undefined)
      .finally(() => {
        if (controller === next) controller = null;
      });
    return true;
  };

  return {
    trigger,
    abort,
    reset,
    isInFlight: () => controller !== null,
  };
}
