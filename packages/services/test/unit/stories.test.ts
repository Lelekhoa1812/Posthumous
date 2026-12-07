import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AddStoryRequestSchema,
  STORY_PAGE_DEFAULT_LIMIT,
  STORY_PAGE_MAX_LIMIT,
  approveAllReady,
  clampStoryPage,
  countWord,
  mapReviewFacts,
  nextKeeperAction,
  quoteRange,
  reviewOutcome,
  storyAccess,
  storyPhase,
} from "@posthumous/contracts";
import { MemoryError } from "@posthumous/memory";

/**
 * Named mocks for Wave 13B service unit tests (AGENTS.md invariant 8):
 * `@posthumous/db` is mocked with `mockWithActor` / `mockWithJob` (and a throwing `mockWithOwner`
 * guard to prove Invariant 1), and `@posthumous/memory` `runClaimExtraction` is replaced with a
 * named mock spy.
 */
const WS = "00000000-0000-4000-8000-0000000003a1";
const SUBJECT = "00000000-0000-4000-8000-0000000003a2";
const OWNER = "00000000-0000-4000-8000-0000000003b1";
const CONTRIBUTOR = "00000000-0000-4000-8000-0000000003b2";

type MockAsset = { id: string; state: string; created_at: Date; uploader_id: string };
type MockVersion = { id: string; asset_id: string; version: number; metadata_json: Record<string, unknown> };
type MockJob = { state: string; idempotency_key: string };
type MockClaimRow = { claim_id: string; statement: string; review_state: "APPROVED" | "RESTRICTED"; asset_id: string };
type MockPendingRow = { job_id: string; workspace_id: string; subject_id: string; asset_id: string };

type MockDbState = {
  rolesByAccount: Record<string, string[]>;
  assets: MockAsset[];
  versions: MockVersion[];
  jobs: MockJob[];
  claims: MockClaimRow[];
  pendingExtractions: MockPendingRow[];
  pendingQueryError: Error | null;
  lastPendingArgs: number[];
  withJobScopes: Array<{ workspaceId: string; subjectId?: string | null }>;
  withOwnerCalls: number;
};

let mockDb: MockDbState;
const mockRunClaimExtraction = vi.fn();

function resetMockDb(): void {
  mockDb = {
    rolesByAccount: {
      [OWNER]: ["OWNER"],
      [CONTRIBUTOR]: ["CONTRIBUTOR"],
    },
    assets: [],
    versions: [],
    jobs: [],
    claims: [],
    pendingExtractions: [],
    pendingQueryError: null,
    lastPendingArgs: [],
    withJobScopes: [],
    withOwnerCalls: 0,
  };
  mockRunClaimExtraction.mockReset();
}

function createMockTx(accountId?: string) {
  const tx = {
    selectFrom(table: string) {
      let assetFilter: string[] | null = null;
      const chain: Record<string, unknown> = {
        innerJoin: () => chain,
        select: () => chain,
        selectAll: () => chain,
        where: (col: string, op: string, val: unknown) => {
          if (table === "claims" && col === "segments.asset_id" && op === "in" && Array.isArray(val)) {
            assetFilter = val as string[];
          }
          return chain;
        },
        orderBy: () => chain,
        executeTakeFirst: async () => {
          if (table === "subjects") {
            return {
              id: SUBJECT,
              workspace_id: WS,
              owner_account_id: OWNER,
              lifecycle_state: "ACTIVE_MEMORIAL",
              frozen_from_state: null,
              deceased_attested_at: new Date("2025-01-01T00:00:00.000Z"),
              active_snapshot_id: null,
              policy_epoch: 1,
            };
          }
          if (table === "claims") {
            return { n: mockDb.claims.filter((c) => c.review_state === "RESTRICTED").length };
          }
          return undefined;
        },
        executeTakeFirstOrThrow: async () => {
          if (table === "accounts") return { adult_attested_at: new Date("2025-01-01T00:00:00.000Z") };
          throw new Error(`Unexpected executeTakeFirstOrThrow on ${table}`);
        },
        execute: async () => {
          if (table === "memberships") {
            return (mockDb.rolesByAccount[accountId ?? ""] ?? []).map((role) => ({ role, subject_id: SUBJECT }));
          }
          if (table === "consent_state") return [{ purpose: "archive", state: "ACTIVE" }];
          if (table === "grants" || table === "audience_members" || table === "audiences") return [];
          if (table === "assets") return mockDb.assets;
          if (table === "asset_versions") return mockDb.versions;
          if (table === "workflow_jobs") return mockDb.jobs;
          if (table === "claims") {
            return assetFilter ? mockDb.claims.filter((c) => assetFilter!.includes(c.asset_id)) : mockDb.claims;
          }
          return [];
        },
      };
      return chain;
    },
    _raw: async (strings: TemplateStringsArray, values: unknown[]) => {
      const text = strings.join(" ");
      if (text.includes("pending_extraction_jobs")) {
        if (mockDb.pendingQueryError) throw mockDb.pendingQueryError;
        const params = values.filter((p): p is number => typeof p === "number");
        mockDb.lastPendingArgs = params;
        const limit = params[1] ?? 3;
        return { rows: mockDb.pendingExtractions.slice(0, limit) };
      }
      return { rows: [] };
    },
  };
  return tx;
}

vi.mock("@posthumous/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@posthumous/db")>();
  return {
    ...actual,
    sql: (strings: TemplateStringsArray, ...values: unknown[]) => ({
      execute: (tx: { _raw: (s: TemplateStringsArray, v: unknown[]) => Promise<{ rows: unknown[] }> }) => tx._raw(strings, values),
    }),
    withActor: async (actor: { accountId: string }, fn: (tx: unknown) => unknown) => fn(createMockTx(actor.accountId)),
    withJob: async (scope: { workspaceId: string; subjectId?: string | null }, fn: (tx: unknown) => unknown) => {
      mockDb.withJobScopes.push(scope);
      return fn(createMockTx());
    },
    withOwner: async () => {
      mockDb.withOwnerCalls += 1;
      throw new Error("withOwner must never be called from stories service");
    },
  };
});

vi.mock("@posthumous/memory", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@posthumous/memory")>();
  return {
    ...actual,
    runClaimExtraction: (...args: unknown[]) => mockRunClaimExtraction(...args),
  };
});

const storiesService = await import("../../src/stories");

const CLAIM = "00000000-0000-4000-8000-0000000000c1";
const OTHER = "00000000-0000-4000-8000-0000000000c2";

function makeUuid(prefix: string, n: number): string {
  return `00000000-0000-4000-8000-${prefix}${String(n).padStart(8, "0")}`;
}

beforeEach(() => {
  resetMockDb();
  storiesService.configureStoriesRuntimeForTests({
    router: { complete: vi.fn() } as unknown as Parameters<typeof storiesService.configureStoriesRuntimeForTests>[0]["router"],
  });
});

describe("story role matrix", () => {
  it("keeps a listener out and opens the right doors for each role", () => {
    expect(storyAccess(["VIEWER"])).toEqual({ add: false, review: false, publish: false, enter: false });
    expect(storyAccess(["CONTRIBUTOR"]).add).toBe(true);
    expect(storyAccess(["CONTRIBUTOR"]).review).toBe(false);
    expect(storyAccess(["CONTRIBUTOR"]).publish).toBe(false);
    expect(storyAccess(["REVIEWER"])).toMatchObject({ add: false, review: true, publish: false, enter: true });
    expect(storyAccess(["EXECUTOR"]).publish).toBe(true);
    expect(storyAccess(["OWNER", "VIEWER"]).enter).toBe(true);
    expect(storyAccess(["SUBJECT"]).add).toBe(true);
  });
});

describe("story view model", () => {
  it("maps phases from the real asset and job states", () => {
    expect(storyPhase("PROCESSING", "PENDING")).toBe("reading");
    expect(storyPhase("PROCESSING", "RUNNING")).toBe("reading");
    expect(storyPhase("REVIEW_REQUIRED", "SUCCEEDED")).toBe("ready");
    expect(storyPhase("PROCESSING", "FAILED_RETRYABLE")).toBe("failed");
    expect(storyPhase("APPROVED", "SUCCEEDED")).toBe("kept");
    expect(storyPhase("REJECTED", "SUCCEEDED")).toBe("left_out");
  });

  it("maps pending facts and never treats a contributor story as the subject's words", () => {
    const facts = mapReviewFacts("CONTRIBUTOR", [
      {
        claimId: CLAIM,
        statement: "She kept a blue teapot.",
        quote: "blue teapot",
        quoteCharStart: 4,
        quoteCharEnd: 99,
        assertionKind: "THIRD_PARTY",
        sensitivity: "NORMAL",
        reviewState: "PENDING",
        flags: ["DUPLICATE"],
      },
      {
        claimId: OTHER,
        statement: "Already kept.",
        quote: "kept",
        quoteCharStart: 0,
        quoteCharEnd: 4,
        assertionKind: "SUBJECT_DIRECT",
        sensitivity: "HIGH_RISK",
        reviewState: "APPROVED",
        flags: ["HIGH_RISK"],
      },
    ]);
    expect(facts).toHaveLength(1);
    expect(facts[0]).toMatchObject({
      claimId: CLAIM,
      familyWords: true,
      repeats: true,
      sensitive: false,
      reviewState: "PENDING",
    });
    const own = mapReviewFacts("SUBJECT", [
      {
        claimId: CLAIM,
        statement: "I taught at the river school.",
        quote: "river school",
        quoteCharStart: 0,
        quoteCharEnd: 1,
        assertionKind: "SUBJECT_DIRECT",
        sensitivity: "NORMAL",
        reviewState: "PENDING",
        flags: ["CONTRADICTS", "HIGH_RISK"],
      },
    ]);
    expect(own[0]).toMatchObject({ familyWords: false, disagrees: true, sensitive: true });
  });

  it("highlights the quote inside the story and falls back when offsets drift", () => {
    const text = "In 1978 I taught at the river school.";
    const taught = text.indexOf("taught");
    expect(quoteRange(text, taught, taught + "taught".length, "taught")).toEqual({ start: taught, end: taught + "taught".length });
    expect(quoteRange(text, 1, 4, "1978")).toEqual({ start: text.indexOf("1978"), end: text.indexOf("1978") + "1978".length });
    expect(quoteRange(text, null, null, "missing words")).toBeNull();
  });

  it("blocks approve-all until every fact was shown", () => {
    expect(approveAllReady([], [CLAIM, OTHER])).toBe(false);
    expect(approveAllReady([CLAIM], [CLAIM, OTHER])).toBe(false);
    expect(approveAllReady([OTHER, CLAIM], [CLAIM, OTHER])).toBe(true);
    expect(approveAllReady([], [])).toBe(false);
  });

  it("names the result of a correction or a private fact", () => {
    expect(reviewOutcome({ approveText: true, claims: [{ decision: "APPROVE", correctedStatement: "A clearer line." }] })).toBe(
      "corrected",
    );
    expect(reviewOutcome({ approveText: true, claims: [{ decision: "RESTRICT" }] })).toBe("private");
    expect(
      reviewOutcome({
        approveText: true,
        claims: [
          { decision: "APPROVE", correctedStatement: "A clearer line." },
          { decision: "RESTRICT" },
        ],
      }),
    ).toBe("corrected_private");
    expect(reviewOutcome({ approveText: false, claims: [{ decision: "REJECT" }] })).toBe("left_out");
  });

  it("picks one next action and says small counts in words", () => {
    const open = { add: true, review: true, publish: true, enter: true };
    expect(nextKeeperAction(open, { failed: 1, ready: 2, reading: 1, kept: 3 })).toBe("retry");
    expect(nextKeeperAction(open, { failed: 0, ready: 1, reading: 1, kept: 0 })).toBe("review");
    expect(nextKeeperAction(open, { failed: 0, ready: 0, reading: 1, kept: 0 })).toBe("wait");
    expect(nextKeeperAction(open, { failed: 0, ready: 0, reading: 0, kept: 2 })).toBe("publish");
    expect(nextKeeperAction({ add: true, review: false, publish: false, enter: true }, { failed: 0, ready: 0, reading: 0, kept: 1 })).toBe(
      "add",
    );
    expect(nextKeeperAction({ add: false, review: false, publish: false, enter: false }, { failed: 0, ready: 0, reading: 0, kept: 0 })).toBe(
      "rest",
    );
    expect(countWord(3, "en")).toBe("three");
    expect(countWord(3, "vi")).toBe("ba");
    expect(countWord(0, "vi")).toBe("không");
    expect(AddStoryRequestSchema.safeParse({ text: "  A letter. ", language: "vi", authorship: "SUBJECT", audienceId: null, rightsConfirmed: true }).success).toBe(
      true,
    );
    expect(AddStoryRequestSchema.safeParse({ text: "A letter.", language: "vi", authorship: "SUBJECT", audienceId: null, rightsConfirmed: false }).success).toBe(
      false,
    );
  });
});

describe("Wave 13B story desk pagination, O(1) job lookup & post-approval claims", () => {
  it("clamps pagination limit to 1..100 and offset to >= 0 with defaults 30 and 0", () => {
    expect(clampStoryPage()).toEqual({ limit: STORY_PAGE_DEFAULT_LIMIT, offset: 0 });
    expect(clampStoryPage({ limit: 0, offset: -5 })).toEqual({ limit: 1, offset: 0 });
    expect(clampStoryPage({ limit: 500, offset: 12.9 })).toEqual({ limit: STORY_PAGE_MAX_LIMIT, offset: 12 });
    expect(clampStoryPage({ limit: Number.NaN, offset: Number.NaN })).toEqual({ limit: 30, offset: 0 });
  });

  it("indexes extraction jobs in O(1) by asset ID extracted from idempotency_key", () => {
    const assetIdByVersionId = new Map<string, string>();
    const knownAssets = new Set<string>();
    const jobs: MockJob[] = [];
    for (let i = 1; i <= 1000; i += 1) {
      const assetId = makeUuid("a100", i);
      const versionId = makeUuid("b100", i);
      assetIdByVersionId.set(versionId, assetId);
      knownAssets.add(assetId);
      jobs.push({
        state: i % 5 === 0 ? "FAILED_RETRYABLE" : "SUCCEEDED",
        idempotency_key: `${versionId}:extract_claims:text-v1:hash`,
      });
    }
    const directAsset = makeUuid("a200", 1);
    knownAssets.add(directAsset);
    jobs.push({ state: "PENDING", idempotency_key: `${directAsset}:extract_claims:text-v1:direct` });

    const indexed = storiesService.indexJobsByAssetId(jobs, assetIdByVersionId, knownAssets);
    expect(indexed.size).toBe(1001);
    expect(indexed.get(makeUuid("a100", 5))?.state).toBe("FAILED_RETRYABLE");
    expect(indexed.get(makeUuid("a100", 7))?.state).toBe("SUCCEEDED");
    expect(indexed.get(directAsset)?.state).toBe("PENDING");
  });

  it("paginates getStoryDesk with hasMore/nextOffset while preserving totals and exposing approved claims", async () => {
    for (let i = 1; i <= 5; i += 1) {
      const assetId = makeUuid("c100", i);
      const versionId = makeUuid("d100", i);
      mockDb.assets.push({
        id: assetId,
        state: i <= 2 ? "APPROVED" : i === 3 ? "PROCESSING" : "REVIEW_REQUIRED",
        created_at: new Date(2026, 0, 10 - i),
        uploader_id: OWNER,
      });
      mockDb.versions.push({
        id: versionId,
        asset_id: assetId,
        version: 1,
        metadata_json: { title: `Story ${i}`, authorship: "SUBJECT", language: "en" },
      });
      mockDb.jobs.push({
        state: i === 3 ? "FAILED_RETRYABLE" : "SUCCEEDED",
        idempotency_key: `${versionId}:extract_claims:text-v1:hash`,
      });
    }
    mockDb.claims = [
      { claim_id: CLAIM, statement: "She taught piano on Sundays.", review_state: "APPROVED", asset_id: makeUuid("c100", 1) },
      { claim_id: OTHER, statement: "A private medical note.", review_state: "RESTRICTED", asset_id: makeUuid("c100", 1) },
    ];

    const page1 = await storiesService.getStoryDesk({ accountId: OWNER }, SUBJECT, { limit: 2, offset: 0 });
    expect(page1.stories).toHaveLength(2);
    expect(page1.hasMore).toBe(true);
    expect(page1.nextOffset).toBe(2);
    expect(page1.counts).toEqual({ failed: 1, ready: 2, reading: 0, kept: 2, leftOut: 0 });
    expect(page1.stories[0]?.claims).toEqual([
      { id: CLAIM, text: "She taught piano on Sundays.", state: "APPROVED", canRestrict: true },
      { id: OTHER, text: "A private medical note.", state: "RESTRICTED", canRestrict: false },
    ]);

    const page2 = await storiesService.getStoryDesk({ accountId: OWNER }, SUBJECT, { limit: 2, offset: 2 });
    expect(page2.stories).toHaveLength(2);
    expect(page2.stories[0]?.phase).toBe("failed");
    expect(page2.hasMore).toBe(true);
    expect(page2.nextOffset).toBe(4);

    const page3 = await storiesService.getStoryDesk({ accountId: OWNER }, SUBJECT, { limit: 2, offset: 4 });
    expect(page3.stories).toHaveLength(1);
    expect(page3.hasMore).toBe(false);
    expect(page3.nextOffset).toBeNull();
  });

  it("sets canRestrict to false for contributors without review permission", async () => {
    const assetId = makeUuid("c200", 1);
    const versionId = makeUuid("d200", 1);
    mockDb.assets.push({ id: assetId, state: "APPROVED", created_at: new Date(), uploader_id: CONTRIBUTOR });
    mockDb.versions.push({
      id: versionId,
      asset_id: assetId,
      version: 1,
      metadata_json: { title: "Family recipe", authorship: "CONTRIBUTOR", language: "en" },
    });
    mockDb.claims.push({ claim_id: CLAIM, statement: "He simmered pho broth overnight.", review_state: "APPROVED", asset_id: assetId });

    const desk = await storiesService.getStoryDesk({ accountId: CONTRIBUTOR }, SUBJECT);
    expect(desk.stories[0]?.claims).toEqual([
      { id: CLAIM, text: "He simmered pho broth overnight.", state: "APPROVED", canRestrict: false },
    ]);
  });
});

describe("Wave 13B drainPendingExtractions", () => {
  it("uses withJob (never withOwner), enforces bounded limit 1..10, and returns counts only with zero content logs", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      for (let i = 1; i <= 12; i += 1) {
        mockDb.pendingExtractions.push({
          job_id: makeUuid("e100", i),
          workspace_id: WS,
          subject_id: SUBJECT,
          asset_id: makeUuid("f100", i),
        });
      }
      mockRunClaimExtraction.mockResolvedValue({ claims: 2, rejected: 0, rejectionReasons: {}, latencyMs: [10], replayed: false });

      const capped = await storiesService.drainPendingExtractions({ limit: 50 });
      expect(mockDb.withOwnerCalls).toBe(0);
      expect(mockDb.withJobScopes).toHaveLength(1);
      expect(mockDb.lastPendingArgs).toEqual([storiesService.EXTRACTION_DRAIN_GRACE_SECONDS, storiesService.EXTRACTION_DRAIN_MAX_LIMIT]);
      expect(capped).toEqual({ scanned: 10, processed: 10, failed: 0 });
      expect(mockRunClaimExtraction).toHaveBeenCalledTimes(10);
      expect(logSpy).not.toHaveBeenCalled();
      expect(infoSpy).not.toHaveBeenCalled();
      expect(errorSpy).not.toHaveBeenCalled();
    } finally {
      logSpy.mockRestore();
      infoSpy.mockRestore();
      errorSpy.mockRestore();
    }
  });

  it("isolates failures and skips extraction_in_progress conflicts cleanly", async () => {
    mockDb.pendingExtractions = [
      { job_id: makeUuid("e200", 1), workspace_id: WS, subject_id: SUBJECT, asset_id: makeUuid("f200", 1) },
      { job_id: makeUuid("e200", 2), workspace_id: WS, subject_id: SUBJECT, asset_id: makeUuid("f200", 2) },
      { job_id: makeUuid("e200", 3), workspace_id: WS, subject_id: SUBJECT, asset_id: makeUuid("f200", 3) },
    ];
    mockRunClaimExtraction
      .mockResolvedValueOnce({ claims: 1 })
      .mockRejectedValueOnce(new MemoryError("conflict", "extraction_in_progress"))
      .mockRejectedValueOnce(new Error("SENSITIVE_STORY_TEXT_MUST_NOT_LEAK"));

    const result = await storiesService.drainPendingExtractions();
    expect(mockDb.lastPendingArgs).toEqual([60, 3]);
    expect(result).toEqual({ scanned: 3, processed: 1, failed: 1 });
    expect(JSON.stringify(result)).not.toContain("SENSITIVE_STORY_TEXT");
  });

  it("degrades gracefully with zero counts if migration 0043 function is not yet applied", async () => {
    const err = Object.assign(new Error("function app.pending_extraction_jobs(integer, integer) does not exist"), { code: "42883" });
    mockDb.pendingQueryError = err;

    const result = await storiesService.drainPendingExtractions({ limit: 3 });
    expect(result).toEqual({ scanned: 0, processed: 0, failed: 0 });
    expect(mockRunClaimExtraction).not.toHaveBeenCalled();
  });

  it("stops sequential extractions once deadlineMs is reached so the 60s cron budget is respected", async () => {
    mockDb.pendingExtractions = [
      { job_id: makeUuid("e300", 1), workspace_id: WS, subject_id: SUBJECT, asset_id: makeUuid("f300", 1) },
      { job_id: makeUuid("e300", 2), workspace_id: WS, subject_id: SUBJECT, asset_id: makeUuid("f300", 2) },
    ];
    const nowSpy = vi.spyOn(Date, "now");
    try {
      // 1st call (pre-query check): t=1000, 2nd call (before job 1): t=1000, 3rd call (before job 2): t=5000 (past deadline 2000).
      nowSpy.mockReturnValueOnce(1000).mockReturnValueOnce(1000).mockReturnValueOnce(5000);
      mockRunClaimExtraction.mockResolvedValue({ claims: 1 });

      const result = await storiesService.drainPendingExtractions({ limit: 3, deadlineMs: 2000 });
      expect(result).toEqual({ scanned: 2, processed: 1, failed: 0 });
      expect(mockRunClaimExtraction).toHaveBeenCalledTimes(1);
    } finally {
      nowSpy.mockRestore();
    }
  });
});
