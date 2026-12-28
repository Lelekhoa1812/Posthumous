import { createHash } from "node:crypto";
import {
  EMBED_MS,
  HISTORY_TURNS,
  classify,
  extractQuery,
  isMoreRequest,
  isOpenInvitation,
  isContextDependent,
  loadApprovedStyle,
  priorSegmentIdsFrom,
  priorTurnsFrom,
  retrievalText,
  retrieve,
  withDeadline,
  type EvidencePack,
  type PriorTurn,
  type PriorTurnRow,
  type RetrieveFn,
  type RetrieveOptions,
  type TurnScope,
} from "@posthumous/answer";
import { UuidSchema } from "@posthumous/contracts";
import { withActor, type Tx } from "@posthumous/db";
import { DEFAULT_EMBEDDING_MODEL_ID, type StyleProfile } from "@posthumous/memory";
import { embed, liveStateStore, type RouterStateStore } from "@posthumous/router";
import { redisKeyNamespace } from "@posthumous/store-scope";
import { z } from "zod";
import { ServiceError } from "./errors";
import { talkAccess } from "./talk-access";
import { talkRetrieveMs } from "./talk-retrieve-ms";
import type { ServiceActor } from "./types";

/** Ephemeral in-process speculative retrieval cache TTL (ms). */
export const TALK_PREFETCH_TTL_MS = 8_000;

/** Hard cap on concurrent in-process speculative cache entries (LRU eviction). */
export const TALK_PREFETCH_MAX_ENTRIES = 32;

/** Minimum word count before speculative retrieval runs (avoids noisy single-word partials). */
export const TALK_PREFETCH_MIN_WORDS = 3;

/** Maximum character length accepted for speculative retrieval input. */
export const TALK_PREFETCH_MAX_CHARS = 500;

export const TalkPrefetchRequestSchema = z.strictObject({
  text: z.string().trim().min(1).max(TALK_PREFETCH_MAX_CHARS),
  locale: z.enum(["en", "vi"]).default("en"),
});

export type TalkPrefetchRequest = z.infer<typeof TalkPrefetchRequestSchema>;

/** Strictly metadata-only response: never returns subject content or evidence text. */
export type TalkPrefetchResponse = {
  prefetched: true;
  policyEpoch: number;
  ttlMs: number;
};

export type PrefetchedTalkContext = {
  pack: EvidencePack;
  style: StyleProfile | null;
  policyEpoch: number;
  expiresAt: number;
  /** Latest committed turn id at prefetch time, or null when no committed turns exist yet. */
  lastTurnId: string | null;
  /** Raw lookup text used for embedding & retrieval (equals `retrievalText` on context-dependent follow-ups). */
  lookupRaw: string;
  /** Normalised lookup text matching `normalisePrefetchText(lookupRaw)`. */
  lookupText: string;
  /** True when the prefetched retrieval expanded a context-dependent follow-up with prior turn history. */
  contextDependent: boolean;
};

/** What a warm prefetch hands the talk service so it can plan ahead. Never leaves the server. */
export type WarmTalkContext = {
  accountId: string;
  sessionId: string;
  text: string;
  locale: "en" | "vi";
  pack: EvidencePack;
  history: PriorTurn[];
  contextDependent: boolean;
};

export type TalkPrefetchTestRuntime = {
  /** Named mock query embedder for tests. Rejected outside Vitest (Invariant 8). */
  embedQuery?: (text: string, opts: { signal?: AbortSignal; deadlineMs: number; modelId?: string }) => Promise<number[] | null>;
  /** Named mock retrieval function for tests. */
  retrieve?: RetrieveFn;
  /** Named mock style loader for tests. */
  loadStyle?: (tx: Tx, ref: { subjectId: string; personaVersionId: string }) => Promise<StyleProfile | null>;
  /** Deterministic clock for tests. */
  now?: () => number;
};

/**
 * Strictly ephemeral, bounded in-process RAM cache (Invariant 7: zero Redis or Mongo storage of
 * subject content, prompts, transcripts or embeddings). Keys are SHA-256 digests bound to
 * `(accountId, sessionId, policyEpoch, normalise(text))`.
 */
const prefetchCache = new Map<string, PrefetchedTalkContext>();

let testRuntime: TalkPrefetchTestRuntime = {};
let sharedRouterStore: RouterStateStore | null = null;

function isTestEnv(): boolean {
  return Boolean(process.env.VITEST) && process.env.NODE_ENV !== "production";
}

function hasTestOverrides(): boolean {
  return Boolean(testRuntime.embedQuery || testRuntime.retrieve || testRuntime.loadStyle || testRuntime.now);
}

function rejectMock(): void {
  if (!isTestEnv() && hasTestOverrides()) {
    throw new Error("mock adapters are rejected");
  }
}

function clockNow(): number {
  return (testRuntime.now ?? Date.now)();
}

/**
 * Injects named test doubles for speculative retrieval tests.
 * Guarded by `process.env.VITEST` so production code rejects mock adapters (Invariant 8).
 */
export function configureTalkPrefetchForTests(next: TalkPrefetchTestRuntime | null): void {
  if (!isTestEnv()) {
    throw new Error("mock adapters are rejected outside tests");
  }
  testRuntime = next ?? {};
}

/** Clears all entries from the ephemeral in-process speculative cache (tests only). */
export function clearPrefetchCacheForTests(): void {
  if (!isTestEnv()) {
    throw new Error("mock adapters are rejected outside tests");
  }
  prefetchCache.clear();
}

/** Normalises query text for speculative cache matching (NFC, lowercase, punctuation stripped). */
export function normalisePrefetchText(text: string): string {
  return text
    .normalize("NFC")
    .toLocaleLowerCase("en")
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function countWords(text: string): number {
  const normalised = normalisePrefetchText(text);
  if (!normalised) return 0;
  return normalised.split(" ").filter(Boolean).length;
}

/**
 * Computes the SHA-256 cache digest bound to `(accountId, sessionId, policyEpoch, lastTurnId, normalise(text))`.
 * A `policy_epoch` bump, newly committed turn, or different account/session always hashes to a distinct key.
 */
export function prefetchCacheKey(input: {
  accountId: string;
  sessionId: string;
  policyEpoch: number;
  lastTurnId?: string | null;
  text: string;
}): string {
  const normalised = normalisePrefetchText(input.text);
  const turnToken = input.lastTurnId ?? "";
  return createHash("sha256")
    .update(`${input.accountId}|${input.sessionId}|${input.policyEpoch}|${turnToken}|${normalised}`, "utf8")
    .digest("hex");
}

function pruneExpired(nowMs: number): void {
  for (const [key, entry] of prefetchCache) {
    if (entry.expiresAt <= nowMs) {
      prefetchCache.delete(key);
    }
  }
}

function storePrefetchEntry(key: string, entry: PrefetchedTalkContext, nowMs: number): void {
  pruneExpired(nowMs);
  if (prefetchCache.has(key)) {
    prefetchCache.delete(key);
  }
  while (prefetchCache.size >= TALK_PREFETCH_MAX_ENTRIES) {
    const oldestKey = prefetchCache.keys().next().value;
    if (oldestKey === undefined) break;
    prefetchCache.delete(oldestKey);
  }
  prefetchCache.set(key, entry);
}

function routerStateStore(): RouterStateStore {
  sharedRouterStore ??= liveStateStore(redisKeyNamespace());
  return sharedRouterStore;
}

async function embedPrefetchQuery(
  text: string,
  opts: { signal?: AbortSignal; deadlineMs: number; modelId?: string },
): Promise<number[] | null> {
  rejectMock();
  if (testRuntime.embedQuery) return testRuntime.embedQuery(text, opts);
  try {
    const result = await embed(
      { store: routerStateStore(), env: process.env as Record<string, string> },
      {
        modelId: opts.modelId ?? DEFAULT_EMBEDDING_MODEL_ID,
        inputs: [text],
        inputType: "query",
        signal: opts.signal,
        deadlineMs: opts.deadlineMs,
      },
    );
    return result.vectors[0] ?? null;
  } catch {
    return null;
  }
}

/**
 * Read-only speculative retrieval warm-up for an open talk session (`T7`).
 *
 * Runs zero LLM calls and writes nothing to Postgres, Redis or Mongo. Verifies the session,
 * `policy_epoch` and open talk gate under `withActor` (RLS), then runs `extractQuery`,
 * `embedQuery`, `retrieve` and `loadApprovedStyle` in parallel under `withActor`.
 *
 * Stores the resolved pack strictly in an ephemeral bounded in-process `Map` (max 32 entries,
 * 8 s TTL) and returns metadata only — never subject content or evidence text.
 */
/** True when the real turn would plan this text unchanged (MEMORIAL route, no rewrite). */
export function prefetchWorthwhile(text: string): boolean {
  if (classify(text).route.kind !== "MEMORIAL") return false;
  return !isOpenInvitation(text) && !isMoreRequest(text);
}

export async function prefetchTalkContext(
  actor: ServiceActor,
  sessionId: string,
  input: { text: string; locale: "en" | "vi" } | unknown,
  opts?: { signal?: AbortSignal; onWarm?: (warm: WarmTalkContext) => void },
): Promise<TalkPrefetchResponse> {
  rejectMock();
  const id = UuidSchema.parse(sessionId);
  const validated = TalkPrefetchRequestSchema.parse(input);
  if (countWords(validated.text) < TALK_PREFETCH_MIN_WORDS) {
    throw new ServiceError("invalid", "prefetch_too_short");
  }
  // Only a question the turn will plan as said is worth warming. Warm, neutral, block and crisis routes never plan,
  // and open story and "tell me more" requests are planned from a rewritten question, so a speculative plan could
  // never match: each spent an embed and one or two free-tier plan calls for nothing (audit 2026-12-09 C1, C2).
  if (!prefetchWorthwhile(validated.text)) {
    throw new ServiceError("invalid", "prefetch_not_needed");
  }
  if (opts?.signal?.aborted) {
    throw new ServiceError("conflict", "turn_cancelled");
  }

  const nowMs = clockNow();
  const authContext = await withActor(actor, async (tx) => {
    const session = await tx
      .selectFrom("sessions")
      .select(["id", "subject_id", "snapshot_id", "workspace_id", "state", "expires_at", "policy_epoch"])
      .where("id", "=", id)
      .where("viewer_id", "=", actor.accountId)
      .executeTakeFirst();
    if (!session?.snapshot_id) {
      throw new ServiceError("not_found", "session_not_found");
    }
    if (session.state !== "ACTIVE" || new Date(session.expires_at).getTime() <= nowMs) {
      throw new ServiceError("forbidden", "talk_closed");
    }

    const [subject, snapshot, memberships, grants, recentTurnsDesc] = await Promise.all([
      tx
        .selectFrom("subjects")
        .select(["id", "workspace_id", "active_snapshot_id", "lifecycle_state", "policy_epoch"])
        .where("id", "=", session.subject_id)
        .executeTakeFirst(),
      tx
        .selectFrom("snapshots")
        .select(["id", "status", "embedding_model_id", "persona_version_id"])
        .where("id", "=", session.snapshot_id)
        .executeTakeFirst(),
      tx
        .selectFrom("memberships")
        .select("role")
        .where("account_id", "=", actor.accountId)
        .where("workspace_id", "=", session.workspace_id)
        .where((eb) => eb.or([eb("subject_id", "is", null), eb("subject_id", "=", session.subject_id)]))
        .where("status", "=", "ACTIVE")
        .where("revoked_at", "is", null)
        .execute(),
      tx
        .selectFrom("grants")
        .select(["action", "revoked_at", "valid_from", "expires_at"])
        .where("grantee_account_id", "=", actor.accountId)
        .where("subject_id", "=", session.subject_id)
        .execute(),
      tx
        .selectFrom("turns")
        .select(["id", "request_id", "input_text", "output_envelope"])
        .where("session_id", "=", session.id)
        .where("state", "=", "COMMITTED")
        .where("policy_epoch", "=", session.policy_epoch)
        .orderBy("seq", "desc")
        .limit(HISTORY_TURNS)
        .execute()
        .catch(() => []),
    ]);

    if (!subject) {
      throw new ServiceError("not_found", "subject_not_found");
    }
    const published =
      Boolean(subject.active_snapshot_id) &&
      subject.active_snapshot_id === session.snapshot_id &&
      snapshot?.status === "PUBLISHED";
    const gateState = talkAccess({
      roles: memberships.map((row) => row.role),
      grants: grants.map((row) => ({
        action: row.action,
        revokedAt: row.revoked_at,
        validFrom: row.valid_from,
        expiresAt: row.expires_at,
      })),
      now: new Date(nowMs),
      published,
      lifecycleState: subject.lifecycle_state,
    });
    if (gateState === "unpublished") throw new ServiceError("forbidden", "talk_unpublished");
    if (gateState !== "open") throw new ServiceError("forbidden", "talk_closed");

    const sessionEpoch = Number(session.policy_epoch);
    const subjectEpoch = Number(subject.policy_epoch);
    if (subjectEpoch !== sessionEpoch) {
      throw new ServiceError("forbidden", "talk_closed");
    }

    const lastTurnId = typeof recentTurnsDesc[0]?.id === "string" ? recentTurnsDesc[0].id : null;
    const historyRows: PriorTurnRow[] = [...recentTurnsDesc].reverse();

    return {
      sessionId: session.id,
      subjectId: session.subject_id,
      snapshotId: session.snapshot_id,
      workspaceId: session.workspace_id,
      policyEpoch: subjectEpoch,
      embeddingModelId: snapshot?.embedding_model_id ?? DEFAULT_EMBEDDING_MODEL_ID,
      personaVersionId: snapshot?.persona_version_id ?? null,
      lastTurnId,
      historyRows,
    };
  });

  if (opts?.signal?.aborted) {
    throw new ServiceError("conflict", "turn_cancelled");
  }

  // Match runTurn's context-dependent query expansion & prior-segment diversity under the same policy_epoch
  // so T7 speculative prefetch hits cleanly on multi-turn follow-ups as well as standalone questions.
  const history = priorTurnsFrom(authContext.historyRows);
  const contextDependent = history.length > 0 && isContextDependent(validated.text, validated.locale, history);
  const lookupRaw = contextDependent ? retrievalText(validated.text, history, validated.locale) : validated.text;
  const query = extractQuery(lookupRaw);
  const priorSegmentIds = history.length > 0 ? priorSegmentIdsFrom(authContext.historyRows) : [];
  const retrieveOptions: RetrieveOptions = {
    retrieveBudgetMs: talkRetrieveMs(),
    ...(history.length > 0 && contextDependent ? { history, locale: validated.locale } : {}),
    ...(history.length > 0 && priorSegmentIds.length > 0 ? { priorSegmentIds } : {}),
  };

  const retrieveFn: RetrieveFn = testRuntime.retrieve ?? retrieve;
  const loadStyleFn = testRuntime.loadStyle ?? loadApprovedStyle;

  const stylePromise: Promise<StyleProfile | null> = authContext.personaVersionId
    ? withActor(actor, (tx) =>
        loadStyleFn(tx, {
          subjectId: authContext.subjectId,
          personaVersionId: authContext.personaVersionId as string,
        }),
      ).catch(() => null)
    : Promise.resolve(null);

  const packPromise: Promise<EvidencePack | null> = (async () => {
    const embedding = await embedPrefetchQuery(lookupRaw, {
      signal: opts?.signal,
      deadlineMs: EMBED_MS,
      modelId: authContext.embeddingModelId,
    });
    if (opts?.signal?.aborted) return null;
    const scope: TurnScope = {
      accountId: actor.accountId,
      workspaceId: authContext.workspaceId,
      subjectId: authContext.subjectId,
      snapshotId: authContext.snapshotId,
      policyEpoch: authContext.policyEpoch,
      embeddingModelId: authContext.embeddingModelId,
    };
    try {
      return await withDeadline(talkRetrieveMs(), opts?.signal, () =>
        withActor(actor, (tx) => retrieveFn(tx, scope, query, embedding, retrieveOptions)),
      );
    } catch (error) {
      // A missed speculative retrieve is not a turn. The real question still retrieves on its own.
      if (opts?.signal?.aborted) return null;
      if (error instanceof Error && error.message === "deadline") return null;
      throw error;
    }
  })();

  const [pack, style] = await Promise.all([packPromise, stylePromise]);
  if (opts?.signal?.aborted || !pack) {
    throw new ServiceError("conflict", "turn_cancelled");
  }

  const storedAt = clockNow();
  const key = prefetchCacheKey({
    accountId: actor.accountId,
    sessionId: authContext.sessionId,
    policyEpoch: authContext.policyEpoch,
    lastTurnId: authContext.lastTurnId,
    text: validated.text,
  });
  storePrefetchEntry(
    key,
    {
      pack,
      style,
      policyEpoch: authContext.policyEpoch,
      expiresAt: storedAt + TALK_PREFETCH_TTL_MS,
      lastTurnId: authContext.lastTurnId,
      lookupRaw,
      lookupText: normalisePrefetchText(lookupRaw),
      contextDependent,
    },
    storedAt,
  );

  opts?.onWarm?.({
    accountId: actor.accountId,
    sessionId: authContext.sessionId,
    text: validated.text,
    locale: validated.locale,
    pack,
    history,
    contextDependent,
  });

  return {
    prefetched: true,
    policyEpoch: authContext.policyEpoch,
    ttlMs: TALK_PREFETCH_TTL_MS,
  };
}

/**
 * Consumes and removes a warm speculative context matching `(accountId, sessionId, policyEpoch, lastTurnId, text)`.
 *
 * Always deletes the entry on lookup (whether hit or expired) so packs are single-use and never
 * linger in memory. Returns `null` on cold miss, different instance, bumped `policyEpoch`, new committed turn, or expiry.
 */
export function consumePrefetchedTalkContext(input: {
  accountId: string;
  sessionId: string;
  policyEpoch: number;
  lastTurnId?: string | null;
  text: string;
}): PrefetchedTalkContext | null {
  const key = prefetchCacheKey(input);
  const entry = prefetchCache.get(key);
  if (!entry) return null;
  prefetchCache.delete(key);
  if (entry.expiresAt <= clockNow()) return null;
  if (entry.policyEpoch !== input.policyEpoch) return null;
  return entry;
}
