import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Named mocks for this unit test suite (AGENTS.md invariant 8):
 * `@posthumous/db` is replaced by a mock `withActor` transaction driver and `@posthumous/memory`
 * mutations are replaced by named mock spies, while `@posthumous/core` `decide()`,
 * `requireAbac()`, `allowAbac()`, and `stories.ts` `gate()` run as real production code.
 */

const WS = "00000000-0000-4000-8000-0000000002a1";
const SUBJECT = "00000000-0000-4000-8000-0000000002a2";
const ASSET = "00000000-0000-4000-8000-0000000002a3";
const CLAIM = "00000000-0000-4000-8000-0000000002a4";
const SNAPSHOT = "00000000-0000-4000-8000-0000000002a5";

const OWNER_ACCOUNT = "00000000-0000-4000-8000-0000000002b1";
const SUBJECT_ACCOUNT = "00000000-0000-4000-8000-0000000002b2";
const EXECUTOR_ACCOUNT = "00000000-0000-4000-8000-0000000002b3";
const CONTRIBUTOR_ACCOUNT = "00000000-0000-4000-8000-0000000002b4";
const REVIEWER_ACCOUNT = "00000000-0000-4000-8000-0000000002b5";

type MockGovState = {
  lifecycleState: string;
  deceasedAttested: boolean;
  consents: Array<{ purpose: string; state: string }>;
  rolesByAccount: Record<string, string[]>;
  memoryCalls: string[];
};

let mockState: MockGovState;

function resetMockState(): void {
  mockState = {
    lifecycleState: "ACTIVE_MEMORIAL",
    deceasedAttested: true,
    consents: [{ purpose: "archive", state: "ACTIVE" }],
    rolesByAccount: {
      [OWNER_ACCOUNT]: ["OWNER"],
      [SUBJECT_ACCOUNT]: ["SUBJECT"],
      [EXECUTOR_ACCOUNT]: ["EXECUTOR"],
      [CONTRIBUTOR_ACCOUNT]: ["CONTRIBUTOR"],
      [REVIEWER_ACCOUNT]: ["REVIEWER"],
    },
    memoryCalls: [],
  };
}

function createMockActorTx(accountId: string) {
  return {
    selectFrom(table: string) {
      const chain: Record<string, unknown> = {
        select: () => chain,
        selectAll: () => chain,
        where: () => chain,
        orderBy: () => chain,
        executeTakeFirst: async () => {
          if (table === "subjects") {
            return {
              id: SUBJECT,
              workspace_id: WS,
              owner_account_id: SUBJECT_ACCOUNT,
              lifecycle_state: mockState.lifecycleState,
              frozen_from_state: null,
              deceased_attested_at: mockState.deceasedAttested ? new Date("2025-01-01T00:00:00.000Z") : null,
              active_snapshot_id: null,
              policy_epoch: 1,
            };
          }
          if (table === "snapshots") {
            return { id: SNAPSHOT, subject_id: SUBJECT, workspace_id: WS };
          }
          if (table === "assets") {
            return {
              id: ASSET,
              subject_id: SUBJECT,
              state: "PROCESSING",
              created_at: new Date("2026-01-01T00:00:00.000Z"),
              uploader_id: accountId,
              kind: "TEXT",
            };
          }
          if (table === "segments") return { n: 1 };
          if (table === "claims") return { n: 0 };
          return undefined;
        },
        executeTakeFirstOrThrow: async () => {
          if (table === "accounts") {
            return { adult_attested_at: new Date("2025-01-01T00:00:00.000Z") };
          }
          if (table === "snapshots") {
            return { workspace_id: WS };
          }
          throw new Error(`Unexpected executeTakeFirstOrThrow on ${table}`);
        },
        execute: async () => {
          if (table === "memberships") {
            return (mockState.rolesByAccount[accountId] ?? []).map((role) => ({ role, subject_id: SUBJECT }));
          }
          if (table === "consent_state") return mockState.consents;
          if (table === "grants") return [];
          if (table === "audience_members") return [];
          if (table === "asset_versions") {
            return [{ id: "00000000-0000-4000-8000-0000000002c1", asset_id: ASSET, version: 1, metadata_json: { title: "Letter", authorship: "SUBJECT", language: "en" } }];
          }
          if (table === "workflow_jobs") return [];
          if (table === "retrieval_units") return [{ unit_kind: "PASSAGE" }];
          return [];
        },
      };
      return chain;
    },
  };
}

vi.mock("@posthumous/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@posthumous/db")>();
  return {
    ...actual,
    withActor: async (actor: { accountId: string }, fn: (tx: unknown) => unknown) => fn(createMockActorTx(actor.accountId)),
  };
});

vi.mock("@posthumous/memory", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@posthumous/memory")>();
  return {
    ...actual,
    addStory: async () => {
      mockState.memoryCalls.push("addStory");
      return { assetId: ASSET, versionId: "00000000-0000-4000-8000-0000000002c1", segmentCount: 1, jobId: "00000000-0000-4000-8000-0000000002c2", replayed: false };
    },
    decideStory: async () => {
      mockState.memoryCalls.push("decideStory");
      return { assetId: ASSET, state: "APPROVED", claimsUpdated: 1, policyEpoch: 2 };
    },
    listReview: async () => {
      mockState.memoryCalls.push("listReview");
      return { stories: [] };
    },
    restrictClaim: async () => {
      mockState.memoryCalls.push("restrictClaim");
      return { claimId: CLAIM, reviewState: "RESTRICTED", policyEpoch: 2 };
    },
    publishSnapshot: async () => {
      mockState.memoryCalls.push("publishSnapshot");
      return { snapshotId: SNAPSHOT, subjectId: SUBJECT, version: 1, policyEpoch: 2, replayed: false };
    },
    runClaimExtraction: async () => {
      mockState.memoryCalls.push("runClaimExtraction");
      return { jobId: "00000000-0000-4000-8000-0000000002c2", claimsCreated: 1 };
    },
    buildSnapshot: async () => {
      mockState.memoryCalls.push("buildSnapshot");
      return { snapshotId: SNAPSHOT, integrity: { ok: true, failures: [] } };
    },
  };
});

const memoryService = await import("../../src/memory");
const storiesService = await import("../../src/stories");

const storyInput = {
  workspaceId: WS,
  subjectId: SUBJECT,
  text: "In 1978 she planted a mango tree behind the house.",
  language: "en" as const,
  authorship: "SUBJECT" as const,
  audienceId: null,
  rightsAssertion: "Confirmed for family archive.",
  origin: "TYPED" as const,
  sourceDatePrecision: "UNKNOWN" as const,
};

const decisionInput = {
  workspaceId: WS,
  subjectId: SUBJECT,
  assetId: ASSET,
  approveText: true,
  claims: [{ claimId: CLAIM, decision: "APPROVE" as const }],
};

const restrictInput = {
  workspaceId: WS,
  subjectId: SUBJECT,
  claimId: CLAIM,
};

const submitStoryInput = {
  text: "In 1978 she planted a mango tree behind the house.",
  language: "en" as const,
  authorship: "SUBJECT" as const,
  audienceId: null,
  rightsConfirmed: true as const,
};

const submitReviewInput = {
  approveText: true,
  claims: [{ claimId: CLAIM, decision: "APPROVE" as const }],
};

beforeEach(() => {
  resetMockState();
});

describe("story and claim governance across terminal and frozen lifecycle states", () => {
  const blockedStates: Array<[string, string]> = [
    ["FROZEN", "subject_frozen"],
    ["DELETION_PENDING", "subject_deletion_pending"],
    ["DELETED", "subject_deleted"],
  ];

  it.each(blockedStates)(
    "refuses memory mutations on %s memorials for OWNER, SUBJECT, EXECUTOR, CONTRIBUTOR and REVIEWER",
    async (state, expectedReason) => {
      mockState.lifecycleState = state;

      for (const accountId of [OWNER_ACCOUNT, SUBJECT_ACCOUNT, EXECUTOR_ACCOUNT, CONTRIBUTOR_ACCOUNT]) {
        await expect(memoryService.addStory({ accountId }, storyInput)).rejects.toMatchObject({
          code: "forbidden",
          message: expectedReason,
        });
      }

      for (const accountId of [OWNER_ACCOUNT, SUBJECT_ACCOUNT, EXECUTOR_ACCOUNT, REVIEWER_ACCOUNT]) {
        await expect(memoryService.listReview({ accountId }, SUBJECT)).rejects.toMatchObject({
          code: "forbidden",
          message: expectedReason,
        });
        await expect(memoryService.decideStory({ accountId }, decisionInput)).rejects.toMatchObject({
          code: "forbidden",
          message: expectedReason,
        });
        await expect(memoryService.restrictClaim({ accountId }, restrictInput)).rejects.toMatchObject({
          code: "forbidden",
          message: expectedReason,
        });
      }

      for (const accountId of [OWNER_ACCOUNT, EXECUTOR_ACCOUNT]) {
        await expect(memoryService.publishSnapshot({ accountId }, SNAPSHOT)).rejects.toMatchObject({
          code: "forbidden",
          message: expectedReason,
        });
      }

      expect(mockState.memoryCalls).toHaveLength(0);
    },
  );

  it.each(blockedStates)(
    "refuses stories service mutations (submit, extract, review, hide claim, publish) on %s memorials",
    async (state, expectedReason) => {
      mockState.lifecycleState = state;
      const owner = { accountId: OWNER_ACCOUNT };

      await expect(storiesService.submitStory(owner, SUBJECT, submitStoryInput)).rejects.toMatchObject({
        code: "forbidden",
        message: expectedReason,
      });
      await expect(storiesService.extractStory(owner, SUBJECT, ASSET)).rejects.toMatchObject({
        code: "forbidden",
        message: expectedReason,
      });
      await expect(storiesService.submitStoryReview(owner, SUBJECT, ASSET, submitReviewInput)).rejects.toMatchObject({
        code: "forbidden",
        message: expectedReason,
      });
      await expect(storiesService.hideStoryClaim(owner, CLAIM, { subjectId: SUBJECT })).rejects.toMatchObject({
        code: "forbidden",
        message: expectedReason,
      });
      await expect(storiesService.buildStorySnapshot(owner, SUBJECT)).rejects.toMatchObject({
        code: "forbidden",
        message: expectedReason,
      });
      await expect(storiesService.publishStorySnapshot(owner, SUBJECT, SNAPSHOT)).rejects.toMatchObject({
        code: "forbidden",
        message: expectedReason,
      });

      expect(mockState.memoryCalls).toHaveLength(0);
    },
  );

  it("never swallows invalid_subject_state on non-deceased DRAFT memorials for SUBJECT, CONTRIBUTOR, or REVIEWER", async () => {
    mockState.lifecycleState = "DRAFT";
    mockState.deceasedAttested = false;

    await expect(memoryService.addStory({ accountId: SUBJECT_ACCOUNT }, storyInput)).rejects.toMatchObject({
      code: "forbidden",
      message: "invalid_subject_state",
    });
    await expect(memoryService.addStory({ accountId: CONTRIBUTOR_ACCOUNT }, storyInput)).rejects.toMatchObject({
      code: "forbidden",
      message: "invalid_subject_state",
    });
    await expect(memoryService.decideStory({ accountId: SUBJECT_ACCOUNT }, decisionInput)).rejects.toMatchObject({
      code: "forbidden",
      message: "invalid_subject_state",
    });
    await expect(memoryService.restrictClaim({ accountId: REVIEWER_ACCOUNT }, restrictInput)).rejects.toMatchObject({
      code: "forbidden",
      message: "invalid_subject_state",
    });
    await expect(storiesService.submitStory({ accountId: CONTRIBUTOR_ACCOUNT }, SUBJECT, submitStoryInput)).rejects.toMatchObject({
      code: "forbidden",
      message: "invalid_subject_state",
    });
    await expect(storiesService.submitStoryReview({ accountId: REVIEWER_ACCOUNT }, SUBJECT, ASSET, submitReviewInput)).rejects.toMatchObject({
      code: "forbidden",
      message: "invalid_subject_state",
    });
    expect(mockState.memoryCalls).toHaveLength(0);
  });

  it("permits OWNER on deceased DRAFT and ACTIVE_MEMORIAL, plus SUBJECT, CONTRIBUTOR and REVIEWER in active states", async () => {
    mockState.lifecycleState = "DRAFT";
    mockState.deceasedAttested = true;

    await expect(memoryService.addStory({ accountId: OWNER_ACCOUNT }, storyInput)).resolves.toMatchObject({ assetId: ASSET });
    await expect(memoryService.decideStory({ accountId: OWNER_ACCOUNT }, decisionInput)).resolves.toMatchObject({ assetId: ASSET });
    await expect(memoryService.restrictClaim({ accountId: OWNER_ACCOUNT }, restrictInput)).resolves.toMatchObject({ claimId: CLAIM });

    mockState.lifecycleState = "ACTIVE_MEMORIAL";
    await expect(storiesService.submitStory({ accountId: CONTRIBUTOR_ACCOUNT }, SUBJECT, submitStoryInput)).resolves.toMatchObject({
      assetId: ASSET,
    });
    await expect(storiesService.submitStoryReview({ accountId: REVIEWER_ACCOUNT }, SUBJECT, ASSET, submitReviewInput)).resolves.toMatchObject({
      assetId: ASSET,
    });
    await expect(storiesService.hideStoryClaim({ accountId: OWNER_ACCOUNT }, CLAIM, { subjectId: SUBJECT })).resolves.toMatchObject({
      claimId: CLAIM,
      reviewState: "RESTRICTED",
    });
    await expect(memoryService.publishSnapshot({ accountId: OWNER_ACCOUNT }, SNAPSHOT)).resolves.toMatchObject({
      snapshotId: SNAPSHOT,
    });
  });
});
