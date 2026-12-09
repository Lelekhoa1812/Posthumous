import { createHash } from "node:crypto";
import { plannerUserText, type EvidencePack, type PlanAttempt } from "@posthumous/answer";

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
  parts: KeyParts;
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
  /** Why the misses missed: which planner input differed. Counts only, never content. */
  missBy: { question: number; pack: number; context: number };
};

const entries = new Map<string, Entry>();
const stats: SpeculationStats = { started: 0, hits: 0, misses: 0, superseded: 0, expired: 0, missBy: { question: 0, pack: 0, context: 0 } };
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

type KeyParts = { question: string; pack: string; context: string };

function sha(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/**
 * Hashes of what the planner reads. The pack is hashed as the planner sees it (unit ids, metadata, text,
 * claims, conflicts and their order), not as raw JSON: retrieval scores and ranks, which the planner never
 * reads, can differ between the warm pack and the turn's own copy (seen on the test branch, 2026-12-09).
 * The verifier still checks a reused plan against the turn's pack.
 */
function keyParts(input: SpeculationInput): KeyParts {
  return {
    question: sha(normaliseQuestion(input.question)),
    pack: sha(plannerUserText("", input.pack)),
    context: sha(input.context),
  };
}

export function speculationKey(input: SpeculationInput): string {
  const parts = keyParts(input);
  return sha(`${parts.question}:${parts.pack}:${parts.context}`);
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
  const parts = keyParts(input);
  const key = sha(`${parts.question}:${parts.pack}:${parts.context}`);
  const existing = entries.get(id);
  if (existing && existing.key === key && existing.expiresAt > now) return existing.promise;
  if (existing) {
    drop(id, existing);
    stats.superseded += 1;
  }
  prune(now);
  const controller = new AbortController();
  const promise = plan(controller.signal).catch((): PlanAttempt => ({ plan: null, provider: null, model: null }));
  entries.set(id, { key, parts, controller, promise, expiresAt: now + SPECULATION_TTL_MS });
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
  const parts = keyParts(input);
  if (entry.key !== sha(`${parts.question}:${parts.pack}:${parts.context}`)) {
    entry.controller.abort();
    stats.misses += 1;
    if (parts.question !== entry.parts.question) stats.missBy.question += 1;
    if (parts.pack !== entry.parts.pack) stats.missBy.pack += 1;
    if (parts.context !== entry.parts.context) stats.missBy.context += 1;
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

/**
 * Waits for a speculation, giving up when the turn is stopped or when the turn's own planning budget runs out
 * (audit 2026-12-09 C3: the wait had no deadline, so a slow speculation could add its whole budget to the turn).
 * `timedOut` tells the caller the budget is spent, so it does not start a second full plan.
 */
export function awaitSpeculation(
  promise: Promise<PlanAttempt>,
  signal: AbortSignal,
  deadlineMs?: number,
): Promise<PlanAttempt & { timedOut?: true }> {
  if (signal.aborted) return Promise.resolve({ plan: null, provider: null, model: null });
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const finish = (attempt: PlanAttempt & { timedOut?: true }) => {
      signal.removeEventListener("abort", onAbort);
      if (timer) clearTimeout(timer);
      resolve(attempt);
    };
    const onAbort = () => finish({ plan: null, provider: null, model: null });
    signal.addEventListener("abort", onAbort, { once: true });
    if (deadlineMs != null && deadlineMs > 0) {
      timer = setTimeout(() => finish({ plan: null, provider: null, model: null, timedOut: true }), deadlineMs);
    }
    void promise.then(finish);
  });
}

export function speculationStats(): SpeculationStats {
  return { ...stats, missBy: { ...stats.missBy } };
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
  stats.missBy = { question: 0, pack: 0, context: 0 };
  clock = now ?? (() => Date.now());
}
