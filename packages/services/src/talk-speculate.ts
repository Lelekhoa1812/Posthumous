import { createHash } from "node:crypto";
import type { EvidencePack, PlanAttempt } from "@posthumous/answer";

/**
 * Speculative answer planning (owner decision 2026-12-09).
 *
 * When a warm retrieval pack lands during the listener's end-of-turn pause, the planner starts on that pack
 * before the final transcript arrives. The real turn reuses the result only when the question (normalised),
 * the evidence pack and the conversation context are the same as the ones the speculation used. Otherwise
 * the speculation is aborted and the turn plans as usual. Verification, entailment and grounding always run
 * on the real turn, so a reused plan is checked exactly like a fresh one.
 *
 * State lives only in this process: a bounded Map keyed by viewer and session holding a promise and a hash.
 * Nothing goes to Redis, Mongo or logs (Invariant 7).
 */

/** A speculation older than this is never reused. It covers the planner budget plus the commit gap. */
export const SPECULATION_TTL_MS = 12_000;
/** At most this many sessions hold a speculation at once in one process. */
export const SPECULATION_MAX_ENTRIES = 16;

export type SpeculationInput = {
  question: string;
  pack: EvidencePack;
  context: string;
};

type Entry = {
  key: string;
  controller: AbortController;
  promise: Promise<PlanAttempt>;
  expiresAt: number;
};

export type SpeculationStats = {
  started: number;
  hits: number;
  misses: number;
  superseded: number;
  expired: number;
};

const entries = new Map<string, Entry>();
const stats: SpeculationStats = { started: 0, hits: 0, misses: 0, superseded: 0, expired: 0 };
let clock: () => number = () => Date.now();

function sessionKey(accountId: string, sessionId: string): string {
  return `${accountId}:${sessionId}`;
}

/** Matches the prefetch cache's text normalisation, so a final transcript with punctuation still matches its partial. */
export function normaliseQuestion(text: string): string {
  return text
    .normalize("NFC")
    .toLocaleLowerCase("en")
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Hash of what the planner reads. The pack goes through a JSON round trip first because the turn hands the
 * planner a JSON copy of the retrieved pack.
 */
export function speculationKey(input: SpeculationInput): string {
  const pack = JSON.parse(JSON.stringify(input.pack)) as unknown;
  return createHash("sha256")
    .update(JSON.stringify([normaliseQuestion(input.question), pack, input.context]))
    .digest("hex");
}

function drop(key: string, entry: Entry): void {
  if (entries.get(key) === entry) entries.delete(key);
  entry.controller.abort();
}

function prune(nowMs: number): void {
  for (const [key, entry] of entries) {
    if (entry.expiresAt <= nowMs) {
      drop(key, entry);
      stats.expired += 1;
    }
  }
  while (entries.size >= SPECULATION_MAX_ENTRIES) {
    const oldest = entries.keys().next().value;
    if (oldest === undefined) break;
    const entry = entries.get(oldest);
    if (entry) drop(oldest, entry);
    stats.superseded += 1;
  }
}

/**
 * Starts planning ahead for one session. A newer speculation for the same session replaces and aborts the
 * older one. Returns the running promise so the caller can keep the process alive until it settles.
 */
export function startSpeculativePlan(
  scope: { accountId: string; sessionId: string },
  input: SpeculationInput,
  plan: (signal: AbortSignal) => Promise<PlanAttempt>,
): Promise<PlanAttempt> {
  const now = clock();
  const id = sessionKey(scope.accountId, scope.sessionId);
  const key = speculationKey(input);
  const existing = entries.get(id);
  if (existing && existing.key === key && existing.expiresAt > now) return existing.promise;
  if (existing) {
    drop(id, existing);
    stats.superseded += 1;
  }
  prune(now);
  const controller = new AbortController();
  const promise = plan(controller.signal).catch((): PlanAttempt => ({ plan: null, provider: null, model: null }));
  entries.set(id, { key, controller, promise, expiresAt: now + SPECULATION_TTL_MS });
  stats.started += 1;
  return promise;
}

/**
 * Takes the session's speculation when it was made for exactly this input. A speculation made for anything
 * else is aborted, so a miss stops spending tokens at once. Single use either way.
 */
export function takeSpeculativePlan(
  scope: { accountId: string; sessionId: string },
  input: SpeculationInput,
): Promise<PlanAttempt> | null {
  const id = sessionKey(scope.accountId, scope.sessionId);
  const entry = entries.get(id);
  if (!entry) return null;
  entries.delete(id);
  if (entry.expiresAt <= clock()) {
    entry.controller.abort();
    stats.expired += 1;
    return null;
  }
  if (entry.key !== speculationKey(input)) {
    entry.controller.abort();
    stats.misses += 1;
    return null;
  }
  stats.hits += 1;
  return entry.promise;
}

/** Drops any speculation for a session, for a turn that will not use one (a barge-in turn, say). */
export function cancelSpeculativePlan(scope: { accountId: string; sessionId: string }): void {
  const id = sessionKey(scope.accountId, scope.sessionId);
  const entry = entries.get(id);
  if (!entry) return;
  drop(id, entry);
  stats.misses += 1;
}

/** Waits for a speculation, giving up when the turn is stopped. */
export function awaitSpeculation(promise: Promise<PlanAttempt>, signal: AbortSignal): Promise<PlanAttempt> {
  if (signal.aborted) return Promise.resolve({ plan: null, provider: null, model: null });
  return new Promise((resolve) => {
    const onAbort = () => resolve({ plan: null, provider: null, model: null });
    signal.addEventListener("abort", onAbort, { once: true });
    void promise.then((attempt) => {
      signal.removeEventListener("abort", onAbort);
      resolve(attempt);
    });
  });
}

export function speculationStats(): SpeculationStats {
  return { ...stats };
}

/** Tests only. */
export function resetSpeculationForTests(now?: () => number): void {
  for (const [key, entry] of entries) drop(key, entry);
  entries.clear();
  stats.started = 0;
  stats.hits = 0;
  stats.misses = 0;
  stats.superseded = 0;
  stats.expired = 0;
  clock = now ?? (() => Date.now());
}
