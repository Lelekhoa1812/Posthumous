import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EvidencePack } from "@posthumous/answer";
import type { StyleProfile } from "@posthumous/memory";

/**
 * Named mocks for this file (Invariant 8):
 * - `@posthumous/db` is mocked with a read-only actor transaction serving session, subject,
 *   snapshot, membership and grant rows.
 * - `embedQuery`, `retrieve` and `loadStyle` use named test doubles injected via
 *   `configureTalkPrefetchForTests`.
 */
const SESSION_A = "00000000-0000-4000-8000-0000000000f1";
const SESSION_B = "00000000-0000-4000-8000-0000000000f2";
const SUBJECT = "00000000-0000-4000-8000-0000000000f3";
const WORKSPACE = "00000000-0000-4000-8000-0000000000f4";
const VIEWER_A = "00000000-0000-4000-8000-0000000000f5";
const VIEWER_B = "00000000-0000-4000-8000-0000000000f6";
const SNAPSHOT = "00000000-0000-4000-8000-0000000000f7";
const PERSONA_VERSION = "00000000-0000-4000-8000-0000000000f8";

const FIXED_NOW = Date.parse("2026-12-05T10:00:00.000Z");

type FakeState = {
  sessionState: string;
  sessionExpiresAt: Date;
  sessionEpoch: number;
  subjectEpoch: number;
  subjectLifecycle: string;
  snapshotStatus: string;
  roles: Array<{ role: string }>;
  grants: Array<{ action: string; revoked_at: Date | null; valid_from: Date; expires_at: Date | null }>;
  turns: Array<{ id: string; request_id: string; input_text: string; output_envelope: unknown }>;
};

const fakeDbState: FakeState = {
  sessionState: "ACTIVE",
  sessionExpiresAt: new Date(FIXED_NOW + 30 * 60_000),
  sessionEpoch: 3,
  subjectEpoch: 3,
  subjectLifecycle: "ACTIVE",
  snapshotStatus: "PUBLISHED",
  roles: [{ role: "OWNER" }],
  grants: [],
  turns: [],
};

function makeQueryChain(table: string) {
  const filters: Record<string, unknown> = {};
  const chain = {
    select: () => chain,
    where: (col: unknown, _op?: unknown, val?: unknown) => {
      if (typeof col === "string") filters[col] = val;
      return chain;
    },
    orderBy: () => chain,
    limit: () => chain,
    executeTakeFirst: async () => {
      if (table === "sessions") {
        const id = filters.id as string;
        if (id !== SESSION_A && id !== SESSION_B) return undefined;
        return {
          id,
          subject_id: SUBJECT,
          snapshot_id: SNAPSHOT,
          workspace_id: WORKSPACE,
          state: fakeDbState.sessionState,
          expires_at: fakeDbState.sessionExpiresAt,
          policy_epoch: fakeDbState.sessionEpoch,
        };
      }
      if (table === "subjects") {
        return {
          id: SUBJECT,
          workspace_id: WORKSPACE,
          active_snapshot_id: SNAPSHOT,
          lifecycle_state: fakeDbState.subjectLifecycle,
          policy_epoch: fakeDbState.subjectEpoch,
        };
      }
      if (table === "snapshots") {
        return {
          id: SNAPSHOT,
          status: fakeDbState.snapshotStatus,
          embedding_model_id: "text-embedding-test",
          persona_version_id: PERSONA_VERSION,
        };
      }
      return undefined;
    },
    execute: async () => {
      if (table === "memberships") return fakeDbState.roles;
      if (table === "grants") return fakeDbState.grants;
      if (table === "turns") return fakeDbState.turns;
      return [];
    },
  };
  return chain;
}

vi.mock("@posthumous/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@posthumous/db")>();
  const tx = {
    selectFrom: (table: string) => makeQueryChain(table),
  };
  return {
    ...actual,
    withActor: async (_actor: unknown, fn: (t: unknown) => unknown) => fn(tx),
  };
});

const {
  TALK_PREFETCH_MAX_ENTRIES,
  TALK_PREFETCH_TTL_MS,
  clearPrefetchCacheForTests,
  configureTalkPrefetchForTests,
  consumePrefetchedTalkContext,
  prefetchCacheKey,
  prefetchTalkContext,
} = await import("../../src/talk-prefetch");

const SECRET_EVIDENCE_TEXT = "Grandfather planted mango trees behind the Hue house in 1974.";
const SECRET_STYLE_PHRASE = "Always remember the monsoon season, child.";

function makePack(tag = "default"): EvidencePack {
  return {
    snapshotId: SNAPSHOT,
    units: [
      {
        unitId: `00000000-0000-4000-8000-000000000101`,
        unitKind: "SEGMENT_WINDOW",
        segmentId: `00000000-0000-4000-8000-000000000201`,
        assetId: `00000000-0000-4000-8000-000000000301`,
        segmentVersion: 1,
        text: `${SECRET_EVIDENCE_TEXT} [${tag}]`,
        claimIds: [],
        assertionKind: "SUBJECT_DIRECT",
        authoredBySubject: true,
        contributorRelation: null,
        sourceTitle: "Family notebook",
        sourceDateText: "1974",
        timeFrom: "1974-01-01",
        timeTo: "1974-12-31",
        timePrecision: "YEAR",
        startMs: null,
        endMs: null,
        score: 0.91,
        ranks: { fts: 1, vector: 1 },
      },
    ],
    claims: [],
    conflicts: [],
    tokenEstimate: 42,
  };
}

const mockStyle = {
  signaturePhrases: [SECRET_STYLE_PHRASE],
} as unknown as StyleProfile;

const actorA = { accountId: VIEWER_A, traceId: "trace-prefetch-1" };

let nowMs = FIXED_NOW;

beforeEach(() => {
  nowMs = FIXED_NOW;
  fakeDbState.sessionState = "ACTIVE";
  fakeDbState.sessionExpiresAt = new Date(FIXED_NOW + 30 * 60_000);
  fakeDbState.sessionEpoch = 3;
  fakeDbState.subjectEpoch = 3;
  fakeDbState.subjectLifecycle = "ACTIVE";
  fakeDbState.snapshotStatus = "PUBLISHED";
  fakeDbState.roles = [{ role: "OWNER" }];
  fakeDbState.grants = [];
  fakeDbState.turns = [];
  clearPrefetchCacheForTests();
  configureTalkPrefetchForTests({
    now: () => nowMs,
    embedQuery: async () => [0.1, 0.2, 0.3],
    retrieve: async (_tx, _scope, query) => makePack(query.normalized),
    loadStyle: async () => mockStyle,
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  clearPrefetchCacheForTests();
  configureTalkPrefetchForTests(null);
});

describe("talk-prefetch: cache hit, single-use consume and zero content leak", () => {
  it("hits on matching (account, session, policyEpoch, normalised text), consumes once, and returns zero subject text", async () => {
    const res = await prefetchTalkContext(actorA, SESSION_A, {
      text: "  Tell me about the mango trees in 1974?  ",
      locale: "en",
    });

    // Response is strictly metadata only: zero subject content, evidence text or style phrases.
    expect(res).toEqual({
      prefetched: true,
      policyEpoch: 3,
      ttlMs: TALK_PREFETCH_TTL_MS,
    });
    expect(Object.keys(res).sort()).toEqual(["policyEpoch", "prefetched", "ttlMs"]);
    const serialised = JSON.stringify(res);
    expect(serialised).not.toContain(SECRET_EVIDENCE_TEXT);
    expect(serialised).not.toContain(SECRET_STYLE_PHRASE);
    expect(serialised).not.toContain("mango");

    // Normalisation matches differing punctuation/casing/whitespace.
    const hit = consumePrefetchedTalkContext({
      accountId: VIEWER_A,
      sessionId: SESSION_A,
      policyEpoch: 3,
      text: "tell me about the mango trees in 1974!",
    });
    expect(hit).not.toBeNull();
    expect(hit?.policyEpoch).toBe(3);
    expect(hit?.expiresAt).toBe(FIXED_NOW + TALK_PREFETCH_TTL_MS);
    expect(hit?.pack.units[0]?.text).toContain(SECRET_EVIDENCE_TEXT);
    expect(hit?.style).toBe(mockStyle);

    // Explicit .delete() on consume means a second lookup misses.
    const second = consumePrefetchedTalkContext({
      accountId: VIEWER_A,
      sessionId: SESSION_A,
      policyEpoch: 3,
      text: "tell me about the mango trees in 1974",
    });
    expect(second).toBeNull();
  });

  it("misses automatically when policyEpoch is bumped (security invariant)", async () => {
    await prefetchTalkContext(actorA, SESSION_A, {
      text: "Where did grandfather grow up?",
      locale: "en",
    });

    // Bumped policy_epoch must NEVER reuse a stale pack from epoch 3.
    const bumped = consumePrefetchedTalkContext({
      accountId: VIEWER_A,
      sessionId: SESSION_A,
      policyEpoch: 4,
      text: "Where did grandfather grow up?",
    });
    expect(bumped).toBeNull();

    // Also misses for another account or another session.
    expect(
      consumePrefetchedTalkContext({
        accountId: VIEWER_B,
        sessionId: SESSION_A,
        policyEpoch: 3,
        text: "Where did grandfather grow up?",
      }),
    ).toBeNull();
    expect(
      consumePrefetchedTalkContext({
        accountId: VIEWER_A,
        sessionId: SESSION_B,
        policyEpoch: 3,
        text: "Where did grandfather grow up?",
      }),
    ).toBeNull();

    // Key digests are distinct across epoch, account and session.
    const kEpoch3 = prefetchCacheKey({ accountId: VIEWER_A, sessionId: SESSION_A, policyEpoch: 3, text: "Where did grandfather grow up?" });
    const kEpoch4 = prefetchCacheKey({ accountId: VIEWER_A, sessionId: SESSION_A, policyEpoch: 4, text: "Where did grandfather grow up?" });
    expect(kEpoch3).not.toBe(kEpoch4);
  });

  it("misses automatically after the 8 s TTL expires", async () => {
    await prefetchTalkContext(actorA, SESSION_A, {
      text: "What happened during the monsoon?",
      locale: "en",
    });

    // Advance past the 8 000 ms TTL.
    nowMs = FIXED_NOW + TALK_PREFETCH_TTL_MS;
    const expired = consumePrefetchedTalkContext({
      accountId: VIEWER_A,
      sessionId: SESSION_A,
      policyEpoch: 3,
      text: "What happened during the monsoon?",
    });
    expect(expired).toBeNull();
  });

  it("evicts the least-recently-used entry once the cache exceeds 32 entries", async () => {
    const total = TALK_PREFETCH_MAX_ENTRIES + 1; // 33 entries
    for (let i = 1; i <= total; i += 1) {
      await prefetchTalkContext(actorA, SESSION_A, {
        text: `Tell me memory number ${i} please`,
        locale: "en",
      });
    }

    // Entry 1 (oldest) was evicted when entry 33 arrived.
    expect(
      consumePrefetchedTalkContext({
        accountId: VIEWER_A,
        sessionId: SESSION_A,
        policyEpoch: 3,
        text: "Tell me memory number 1 please",
      }),
    ).toBeNull();

    // Entries 2..33 remain warm and hit.
    for (let i = 2; i <= total; i += 1) {
      const hit = consumePrefetchedTalkContext({
        accountId: VIEWER_A,
        sessionId: SESSION_A,
        policyEpoch: 3,
        text: `Tell me memory number ${i} please`,
      });
      expect(hit).not.toBeNull();
    }
  });
});

describe("talk-prefetch: validation, talk gate and Invariant 8", () => {
  it("rejects queries shorter than 3 words or longer than 500 characters", async () => {
    await expect(
      prefetchTalkContext(actorA, SESSION_A, { text: "Tell me", locale: "en" }),
    ).rejects.toMatchObject({ code: "invalid", message: "prefetch_too_short" });

    const tooLong = "word ".repeat(110).trim();
    await expect(
      prefetchTalkContext(actorA, SESSION_A, { text: tooLong, locale: "en" }),
    ).rejects.toThrow();
  });

  it("refuses prefetch when the talk gate is closed, unpublished, or policy_epoch drifted", async () => {
    const mockRetrieve = vi.fn(async () => makePack());
    configureTalkPrefetchForTests({
      now: () => nowMs,
      embedQuery: async () => [0.1],
      retrieve: mockRetrieve,
      loadStyle: async () => null,
    });

    // Unpublished snapshot
    fakeDbState.snapshotStatus = "DRAFT";
    await expect(
      prefetchTalkContext(actorA, SESSION_A, { text: "Tell me about childhood", locale: "en" }),
    ).rejects.toMatchObject({ code: "forbidden", message: "talk_unpublished" });

    // Closed talk (no roles or live grants)
    fakeDbState.snapshotStatus = "PUBLISHED";
    fakeDbState.roles = [];
    await expect(
      prefetchTalkContext(actorA, SESSION_A, { text: "Tell me about childhood", locale: "en" }),
    ).rejects.toMatchObject({ code: "forbidden", message: "talk_closed" });

    // Policy epoch drifted between subject and session
    fakeDbState.roles = [{ role: "OWNER" }];
    fakeDbState.subjectEpoch = 4;
    await expect(
      prefetchTalkContext(actorA, SESSION_A, { text: "Tell me about childhood", locale: "en" }),
    ).rejects.toMatchObject({ code: "forbidden", message: "talk_closed" });

    expect(mockRetrieve).not.toHaveBeenCalled();
  });

  it("discards aborted prefetch work without populating the cache", async () => {
    const ctl = new AbortController();
    ctl.abort();
    await expect(
      prefetchTalkContext(actorA, SESSION_A, { text: "Tell me about the garden", locale: "en" }, { signal: ctl.signal }),
    ).rejects.toMatchObject({ code: "conflict", message: "turn_cancelled" });

    expect(
      consumePrefetchedTalkContext({
        accountId: VIEWER_A,
        sessionId: SESSION_A,
        policyEpoch: 3,
        text: "Tell me about the garden",
      }),
    ).toBeNull();
  });

  it("binds prefetch cache key to latest committed turnId and expands context-dependent follow-ups with history", async () => {
    const TURN_1 = "00000000-0000-4000-8000-000000000901";
    const TURN_2 = "00000000-0000-4000-8000-000000000902";
    fakeDbState.turns = [
      {
        id: TURN_1,
        request_id: "00000000-0000-4000-8000-000000000911",
        input_text: "Who lived next door?",
        output_envelope: {
          outcome: "ANSWER",
          utterances: [{ kind: "DIRECT", text: "Uncle Hai lived next door.", evidence: [] }],
        },
      },
    ];

    const seenEmbeds: string[] = [];
    const seenRetrieveQueries: string[] = [];
    const seenHistoryCounts: number[] = [];
    configureTalkPrefetchForTests({
      now: () => nowMs,
      embedQuery: async (text) => {
        seenEmbeds.push(text);
        return [0.1, 0.2, 0.3];
      },
      retrieve: async (_tx, _scope, query, _vec, opts) => {
        seenRetrieveQueries.push(query.raw);
        seenHistoryCounts.push(opts?.history?.length ?? 0);
        return makePack("followup");
      },
      loadStyle: async () => mockStyle,
    });

    await prefetchTalkContext(actorA, SESSION_A, {
      text: "Tell me more about him",
      locale: "en",
    });

    expect(seenEmbeds).toEqual(["Who lived next door? Tell me more about him"]);
    expect(seenRetrieveQueries).toEqual(["Who lived next door? Tell me more about him"]);
    expect(seenHistoryCounts).toEqual([1]);

    // Different latest committed turnId must miss cleanly.
    expect(
      consumePrefetchedTalkContext({
        accountId: VIEWER_A,
        sessionId: SESSION_A,
        policyEpoch: 3,
        lastTurnId: TURN_2,
        text: "Tell me more about him",
      }),
    ).toBeNull();

    // Matching latest committed turnId hits with expanded lookup metadata.
    const hit = consumePrefetchedTalkContext({
      accountId: VIEWER_A,
      sessionId: SESSION_A,
      policyEpoch: 3,
      lastTurnId: TURN_1,
      text: "Tell me more about him",
    });
    expect(hit).not.toBeNull();
    expect(hit?.contextDependent).toBe(true);
    expect(hit?.lastTurnId).toBe(TURN_1);
    expect(hit?.lookupRaw).toBe("Who lived next door? Tell me more about him");
  });

  it("passes the talk retrieve deadline into prefetch retrieval so a two-part hop can use that budget", async () => {
    let seen: { retrieveBudgetMs?: number } | undefined;
    configureTalkPrefetchForTests({
      now: () => nowMs,
      embedQuery: async () => [0.1, 0.2, 0.3],
      retrieve: async (_tx, _scope, query, _vector, opts) => {
        seen = opts;
        return makePack(query.normalized);
      },
      loadStyle: async () => mockStyle,
    });

    await prefetchTalkContext(actorA, SESSION_A, {
      text: "Who was the card for, and when was that person born?",
      locale: "en",
    });

    expect(seen?.retrieveBudgetMs).toBe(8_000);
  });

  it("stops a prefetch retrieve that runs past the talk retrieve deadline", async () => {
    vi.stubEnv("ANSWER_RETRIEVE_MS", "80");
    configureTalkPrefetchForTests({
      now: () => nowMs,
      embedQuery: async () => [0.1, 0.2, 0.3],
      retrieve: () => new Promise(() => undefined),
      loadStyle: async () => mockStyle,
    });

    const started = Date.now();
    await expect(
      prefetchTalkContext(actorA, SESSION_A, {
        text: "Who was the card for, and when was that person born?",
        locale: "en",
      }),
    ).rejects.toMatchObject({ code: "conflict", message: "turn_cancelled" });
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(
      consumePrefetchedTalkContext({
        accountId: VIEWER_A,
        sessionId: SESSION_A,
        policyEpoch: 3,
        lastTurnId: null,
        text: "Who was the card for, and when was that person born?",
      }),
    ).toBeNull();
  });

  it("rejects test runtime injection outside Vitest or in production (Invariant 8)", () => {
    vi.stubEnv("VITEST", "");
    expect(() => configureTalkPrefetchForTests({ now: () => 0 })).toThrow(/rejected/i);
    expect(() => clearPrefetchCacheForTests()).toThrow(/rejected/i);

    vi.stubEnv("VITEST", "true");
    vi.stubEnv("NODE_ENV", "production");
    expect(() => configureTalkPrefetchForTests({ now: () => 0 })).toThrow(/rejected/i);
  });
});
