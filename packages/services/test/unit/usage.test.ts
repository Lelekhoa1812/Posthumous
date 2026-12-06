import { loadLimits } from "@posthumous/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ServiceError } from "../../src/errors";

/**
 * Named mocks for this unit test suite (AGENTS.md invariant 8):
 * `@posthumous/db` is replaced by a mock `withActor` transaction driver so `getMemorialUsageSummary`
 * exercises real Zod validation, ABAC `"manage_access"` enforcement, daily voice allowance math,
 * and strict zero-content metadata projection without touching any live Neon database.
 */

const WS = "00000000-0000-4000-8000-0000000001a1";
const SUBJECT = "00000000-0000-4000-8000-0000000001a2";
const OWNER_ACCOUNT = "00000000-0000-4000-8000-0000000001a3";
const SUBJECT_ACCOUNT = "00000000-0000-4000-8000-0000000001a4";
const VIEWER_ACCOUNT = "00000000-0000-4000-8000-0000000001a5";
const CONTRIBUTOR_ACCOUNT = "00000000-0000-4000-8000-0000000001a6";
const REVIEWER_ACCOUNT = "00000000-0000-4000-8000-0000000001a7";
const OPERATOR_ACCOUNT = "00000000-0000-4000-8000-0000000001a8";
const STRANGER_ACCOUNT = "00000000-0000-4000-8000-0000000001a9";
const UNKNOWN_SUBJECT = "00000000-0000-4000-8000-0000000001ff";

type MockUsageDbState = {
  subjectExists: boolean;
  subjectLifecycle: string;
  rolesByAccount: Record<string, string[]>;
  withActorCalls: number;
  withOwnerCalls: number;
  aggregateQueriesExecuted: number;
  speechQueries: Array<{ sql: string; values: unknown[] }>;
  speechRowsByAccount: Record<string, Array<{ used_seconds_today: string | number | null; calls_today: string | number | null }>>;
  speechRows: Array<{ used_seconds_today: string | number | null; calls_today: string | number | null }>;
  replicaRows: Array<{ active_replicas: string | number | null }>;
  assetRows: Array<{ approved_stories: string | number | null }>;
  claimRows: Array<{ approved_claims: string | number | null }>;
  snapshotRows: Array<{ published_snapshots: string | number | null }>;
  exportRows: Array<{ ready_exports: string | number | null; in_flight_exports: string | number | null }>;
  jobRows: Array<{ pending_jobs: string | number | null; failed_jobs: string | number | null }>;
  erasureRows: Array<{ state: string }>;
};

let mockState: MockUsageDbState;

function resetMockState(): void {
  mockState = {
    subjectExists: true,
    subjectLifecycle: "ACTIVE_MEMORIAL",
    rolesByAccount: {
      [OWNER_ACCOUNT]: ["OWNER"],
      [SUBJECT_ACCOUNT]: ["SUBJECT"],
      [VIEWER_ACCOUNT]: ["VIEWER"],
      [CONTRIBUTOR_ACCOUNT]: ["CONTRIBUTOR"],
      [REVIEWER_ACCOUNT]: ["REVIEWER"],
      [OPERATOR_ACCOUNT]: ["TRUST_OPERATOR"],
      [STRANGER_ACCOUNT]: [],
    },
    withActorCalls: 0,
    withOwnerCalls: 0,
    aggregateQueriesExecuted: 0,
    speechQueries: [],
    speechRowsByAccount: {},
    speechRows: [{ used_seconds_today: "145", calls_today: 6 }],
    replicaRows: [{ active_replicas: 1 }],
    assetRows: [{ approved_stories: 14 }],
    claimRows: [{ approved_claims: 42 }],
    snapshotRows: [{ published_snapshots: 2 }],
    exportRows: [{ ready_exports: 1, in_flight_exports: 1 }],
    jobRows: [{ pending_jobs: 3, failed_jobs: 1 }],
    erasureRows: [{ state: "FAILED" }],
  };
}

function createMockActorTx(accountId: string) {
  return {
    _raw: async (strings: TemplateStringsArray, values: unknown[]) => {
      const text = strings.join(" ").toLowerCase();
      mockState.aggregateQueriesExecuted += 1;
      if (text.includes("from speech_usage")) {
        mockState.speechQueries.push({ sql: text, values });
        const queriedAccountId = typeof values[0] === "string" ? values[0] : "";
        if (queriedAccountId && queriedAccountId in mockState.speechRowsByAccount) {
          return { rows: mockState.speechRowsByAccount[queriedAccountId]! };
        }
        return { rows: mockState.speechRows };
      }
      if (text.includes("from replicas")) return { rows: mockState.replicaRows };
      if (text.includes("from assets")) return { rows: mockState.assetRows };
      if (text.includes("from claims")) return { rows: mockState.claimRows };
      if (text.includes("from snapshots")) return { rows: mockState.snapshotRows };
      if (text.includes("from exports")) return { rows: mockState.exportRows };
      if (text.includes("from workflow_jobs")) return { rows: mockState.jobRows };
      if (text.includes("from erasure_requests")) return { rows: mockState.erasureRows };
      throw new Error(`Unexpected raw SQL in usage test: ${text}`);
    },
    selectFrom(table: string) {
      let subjectFilter: unknown;
      const chain: Record<string, unknown> = {
        select: () => chain,
        selectAll: () => chain,
        where: (col: string, _op: string, val: unknown) => {
          if (col === "id") subjectFilter = val;
          return chain;
        },
        executeTakeFirst: async () => {
          if (table === "subjects") {
            if (!mockState.subjectExists || subjectFilter === UNKNOWN_SUBJECT) return undefined;
            return {
              id: SUBJECT,
              workspace_id: WS,
              owner_account_id: SUBJECT_ACCOUNT,
              lifecycle_state: mockState.subjectLifecycle,
              frozen_from_state: null,
              deceased_attested_at: null,
              display_name: "Private Subject Name (Must Never Leak)",
              policy_epoch: 5,
            };
          }
          return undefined;
        },
        executeTakeFirstOrThrow: async () => {
          if (table === "accounts") {
            return { adult_attested_at: new Date("2025-01-01T00:00:00.000Z") };
          }
          throw new Error(`Unexpected executeTakeFirstOrThrow on ${table}`);
        },
        execute: async () => {
          if (table === "memberships") {
            const roles = mockState.rolesByAccount[accountId] ?? [];
            return roles.map((role) => ({ role, subject_id: SUBJECT }));
          }
          if (table === "consent_state") return [];
          if (table === "grants") return [];
          if (table === "audience_members") return [];
          return [];
        },
      };
      return chain;
    },
  };
}

vi.mock("@posthumous/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@posthumous/db")>();
  const mockSql = (strings: TemplateStringsArray, ...values: unknown[]) => ({
    strings,
    values,
    execute: async (tx: { _raw: (s: TemplateStringsArray, v: unknown[]) => Promise<{ rows: unknown[] }> }) =>
      tx._raw(strings, values),
  });
  return {
    ...actual,
    sql: mockSql,
    hasSubjectConsentStatesFn: async () => false,
    withActor: async (actor: { accountId: string }, fn: (tx: unknown) => unknown) => {
      mockState.withActorCalls += 1;
      return fn(createMockActorTx(actor.accountId));
    },
    withOwner: async () => {
      mockState.withOwnerCalls += 1;
      throw new Error("withOwner must never be called from request services");
    },
  };
});

const { getMemorialUsageSummary } = await import("../../src/usage");

beforeEach(() => {
  resetMockState();
});

describe("getMemorialUsageSummary", () => {
  const expectedDailyLimitSeconds = loadLimits().limits.synthetic_voice_minutes_per_viewer_day * 60;

  it("returns metadata-only aggregates for an authorised keeper (OWNER) in a single withActor transaction", async () => {
    const summary = await getMemorialUsageSummary(
      { accountId: OWNER_ACCOUNT, traceId: "trace-usage-1" },
      { subjectId: SUBJECT },
    );

    expect(summary).toEqual({
      subjectId: SUBJECT,
      voice: {
        usedSecondsToday: 145,
        dailyLimitSeconds: expectedDailyLimitSeconds,
        remainingSeconds: expectedDailyLimitSeconds - 145,
        callsToday: 6,
        activeReplicas: 1,
      },
      archive: {
        approvedStories: 14,
        approvedClaims: 42,
        publishedSnapshots: 2,
      },
      operations: {
        readyExports: 1,
        inFlightExports: 1,
        pendingJobs: 3,
        failedJobs: 1,
        latestErasureState: "FAILED",
      },
    });
    expect(mockState.withActorCalls).toBe(1);
    expect(mockState.withOwnerCalls).toBe(0);

    // Invariant 7: zero subject content, names, transcripts, emails, or provider keys in response.
    const serialised = JSON.stringify(summary);
    expect(serialised).not.toContain("Private Subject Name");
    expect(serialised).not.toContain("key_fp");
    expect(serialised).not.toContain("email");
  });

  it("allows the living subject owner (SUBJECT) to inspect usage summary", async () => {
    const summary = await getMemorialUsageSummary({ accountId: SUBJECT_ACCOUNT }, { subjectId: SUBJECT });
    expect(summary.subjectId).toBe(SUBJECT);
    expect(summary.archive.approvedStories).toBe(14);
    expect(mockState.withActorCalls).toBe(1);
    expect(mockState.withOwnerCalls).toBe(0);
  });

  it("scopes daily viewer voice quota to actor.accountId rather than the whole workspace", async () => {
    mockState.speechRowsByAccount = {
      [OWNER_ACCOUNT]: [{ used_seconds_today: "120", calls_today: 4 }],
      [SUBJECT_ACCOUNT]: [{ used_seconds_today: "45", calls_today: 2 }],
    };

    const ownerSummary = await getMemorialUsageSummary({ accountId: OWNER_ACCOUNT }, { subjectId: SUBJECT });
    const subjectSummary = await getMemorialUsageSummary({ accountId: SUBJECT_ACCOUNT }, { subjectId: SUBJECT });

    expect(mockState.speechQueries).toHaveLength(2);
    for (const query of mockState.speechQueries) {
      expect(query.sql).toContain("account_id =");
      expect(query.sql).not.toContain("workspace_id =");
    }
    expect(mockState.speechQueries[0]?.values).toEqual([OWNER_ACCOUNT]);
    expect(mockState.speechQueries[1]?.values).toEqual([SUBJECT_ACCOUNT]);

    expect(ownerSummary.voice.usedSecondsToday).toBe(120);
    expect(ownerSummary.voice.callsToday).toBe(4);
    expect(ownerSummary.voice.remainingSeconds).toBe(expectedDailyLimitSeconds - 120);

    expect(subjectSummary.voice.usedSecondsToday).toBe(45);
    expect(subjectSummary.voice.callsToday).toBe(2);
    expect(subjectSummary.voice.remainingSeconds).toBe(expectedDailyLimitSeconds - 45);
  });

  it("handles zero-row empty state cleanly with zero counts and null latestErasureState", async () => {
    mockState.speechRows = [];
    mockState.replicaRows = [];
    mockState.assetRows = [];
    mockState.claimRows = [];
    mockState.snapshotRows = [];
    mockState.exportRows = [];
    mockState.jobRows = [];
    mockState.erasureRows = [];

    const summary = await getMemorialUsageSummary({ accountId: OWNER_ACCOUNT }, { subjectId: SUBJECT });

    expect(summary).toEqual({
      subjectId: SUBJECT,
      voice: {
        usedSecondsToday: 0,
        dailyLimitSeconds: expectedDailyLimitSeconds,
        remainingSeconds: expectedDailyLimitSeconds,
        callsToday: 0,
        activeReplicas: 0,
      },
      archive: {
        approvedStories: 0,
        approvedClaims: 0,
        publishedSnapshots: 0,
      },
      operations: {
        readyExports: 0,
        inFlightExports: 0,
        pendingJobs: 0,
        failedJobs: 0,
        latestErasureState: null,
      },
    });
  });

  it("clamps daily remainingSeconds at 0 when usedSecondsToday exceeds the daily limit", async () => {
    mockState.speechRows = [{ used_seconds_today: String(expectedDailyLimitSeconds + 240), calls_today: 18 }];

    const summary = await getMemorialUsageSummary({ accountId: OWNER_ACCOUNT }, { subjectId: SUBJECT });

    expect(summary.voice.usedSecondsToday).toBe(expectedDailyLimitSeconds + 240);
    expect(summary.voice.dailyLimitSeconds).toBe(expectedDailyLimitSeconds);
    expect(summary.voice.remainingSeconds).toBe(0);
    expect(summary.voice.callsToday).toBe(18);
  });

  it.each([
    ["VIEWER", VIEWER_ACCOUNT, "role_insufficient"],
    ["CONTRIBUTOR", CONTRIBUTOR_ACCOUNT, "role_insufficient"],
    ["REVIEWER", REVIEWER_ACCOUNT, "role_insufficient"],
    ["TRUST_OPERATOR", OPERATOR_ACCOUNT, "role_insufficient"],
    ["stranger with no role", STRANGER_ACCOUNT, "default_deny"],
  ])("refuses %s with 403 forbidden without running aggregate queries", async (_label, accountId, reason) => {
    await expect(getMemorialUsageSummary({ accountId }, { subjectId: SUBJECT })).rejects.toMatchObject({
      code: "forbidden",
      message: reason,
    });
    expect(mockState.aggregateQueriesExecuted).toBe(0);
  });

  it("throws not_found when the subject does not exist or is hidden by RLS", async () => {
    await expect(
      getMemorialUsageSummary({ accountId: OWNER_ACCOUNT }, { subjectId: UNKNOWN_SUBJECT }),
    ).rejects.toBeInstanceOf(ServiceError);
    await expect(
      getMemorialUsageSummary({ accountId: OWNER_ACCOUNT }, { subjectId: UNKNOWN_SUBJECT }),
    ).rejects.toMatchObject({ code: "not_found", message: "subject_not_found" });
    expect(mockState.aggregateQueriesExecuted).toBe(0);
  });
});
