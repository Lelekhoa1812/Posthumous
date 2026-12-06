import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const testUrl = process.env.NEON_POSTGRES_URL_TEST;
const runIntegration = Boolean(testUrl);

if (runIntegration && testUrl) {
  if (process.env.NEON_POSTGRES_URL && testUrl === process.env.NEON_POSTGRES_URL) {
    throw new Error("NEON_POSTGRES_URL_TEST must not equal NEON_POSTGRES_URL");
  }
  if (testUrl === process.env.NEON_POSTGRES_URL_DIRECT) {
    throw new Error("do not use direct owner URL");
  }
  process.env.NEON_POSTGRES_URL = testUrl;
  delete process.env.NEON_POSTGRES_URL_DIRECT;
}

const run = randomUUID().slice(0, 8);

/**
 * Live Neon test-branch integration suite for Wave 12B + Wave 13B story governance & restriction:
 * - `getStoryDesk` pagination (`limit` / `offset` / `hasMore` / `nextOffset`) and approved `claims` exposure (`canRestrict: true`).
 * - `hideStoryClaim` transitions an approved claim to `RESTRICTED` and bumps `policy_epoch` in the same transaction.
 * - Memorial lifecycle enforcement under real Postgres + ABAC (`allowAbac` fix): `FROZEN` refuses `addStory`, `decideStory`,
 *   and `hideStoryClaim` with `subject_frozen`; `DELETION_PENDING` refuses all three with `subject_deletion_pending`.
 */
describe.skipIf(!runIntegration)("stories pagination, claim restriction & lifecycle governance (Neon test branch)", () => {
  let services: typeof import("../../src/index");
  let db: typeof import("@posthumous/db");
  let helpers: typeof import("./helpers");

  let owner: string;
  let viewer: string;
  let workspaceId: string;
  let subjectId: string;
  let assetApproved1: string;
  let assetApproved2: string;
  let assetApproved3: string;
  let assetReview: string;
  let claim1Id: string;
  let claim2Id: string;
  let reviewClaimId: string;

  const epochOf = async (): Promise<number> => {
    const row = await db.withOwner((tx) =>
      tx.selectFrom("subjects").select("policy_epoch").where("id", "=", subjectId).executeTakeFirstOrThrow(),
    );
    return Number(row.policy_epoch);
  };

  beforeAll(async () => {
    helpers = await import("./helpers");
    db = await import("@posthumous/db");
    services = await import("../../src/index");
    helpers.installStepUpMock();

    owner = await helpers.fixtureAccount(helpers.fixtureIdent("story-gov-owner", run));
    viewer = await helpers.fixtureAccount(helpers.fixtureIdent("story-gov-viewer", run));
    await helpers.attestAdult(owner);
    await helpers.attestAdult(viewer);
    await helpers.grantStepUp(owner);

    const memorial = await services.createMemorial(
      { accountId: owner },
      { displayName: `Story Gov ${run}`, locale: "en", kind: "self", deathConfirmed: false, adultConfirmed: true },
    );
    workspaceId = memorial.workspaceId;
    subjectId = memorial.subjectId;

    // Activate archive consent so contribute/review_evidence ABAC passes (Wave 12B allowAbac no longer swallows consent_required).
    for (const decision of ["PENDING", "VERIFIED", "ACTIVE"] as const) {
      await services.recordConsentEvent(
        { accountId: owner },
        { subjectId, purpose: "archive", version: 1, decision, policyVersion: "pilot-2026-12" },
      );
    }

    await db.withOwner(async (tx) => {
      await tx
        .insertInto("memberships")
        .values({
          workspace_id: workspaceId,
          account_id: viewer,
          subject_id: subjectId,
          role: "VIEWER",
          granted_by: owner,
          status: "ACTIVE",
        })
        .execute();

      const selfEntity = await tx
        .insertInto("person_entities")
        .values({
          workspace_id: workspaceId,
          subject_id: subjectId,
          label: "Self",
          is_subject_self: true,
        })
        .returning("id")
        .executeTakeFirstOrThrow();

      // Seed 4 stories with deterministic created_at ordering (newest first in getStoryDesk):
      // 3 APPROVED stories (kept) + 1 REVIEW_REQUIRED story (ready).
      const seedStory = async (opts: {
        title: string;
        text: string;
        state: "APPROVED" | "REVIEW_REQUIRED";
        ageSeconds: number;
        claimStatement: string;
        claimReviewState: "APPROVED" | "PENDING";
      }) => {
        const asset = await tx
          .insertInto("assets")
          .values({
            workspace_id: workspaceId,
            subject_id: subjectId,
            uploader_id: owner,
            kind: "TEXT",
            source_origin: "FIXTURE",
            rights_assertion: "The keeper confirmed these words may be kept for the family.",
            state: opts.state,
            created_at: db.sql`now() - make_interval(secs => ${opts.ageSeconds})`,
          })
          .returning("id")
          .executeTakeFirstOrThrow();

        await tx
          .insertInto("asset_versions")
          .values({
            workspace_id: workspaceId,
            asset_id: asset.id,
            version: 1,
            metadata_json: { title: opts.title, authorship: "SUBJECT", language: "en" },
          })
          .execute();

        const derivative = await tx
          .insertInto("derivatives")
          .values({
            workspace_id: workspaceId,
            subject_id: subjectId,
            asset_id: asset.id,
            kind: "TEXT_EXTRACT",
            pipeline_version: "story-gov-fixture",
            params_sha256: `fixture-${asset.id}`,
          })
          .returning("id")
          .executeTakeFirstOrThrow();

        const segment = await tx
          .insertInto("segments")
          .values({
            workspace_id: workspaceId,
            subject_id: subjectId,
            derivative_id: derivative.id,
            asset_id: asset.id,
            seq: 1,
            kind: "PARAGRAPH",
            native_text: opts.text,
            review_state: opts.state === "APPROVED" ? "APPROVED" : "PENDING",
            authored_by_subject: true,
          })
          .returning("id")
          .executeTakeFirstOrThrow();

        const claim = await tx
          .insertInto("claims")
          .values({
            workspace_id: workspaceId,
            subject_id: subjectId,
            subject_entity_id: selfEntity.id,
            predicate: "recounted_event",
            object_json: { type: "literal", value: opts.title },
            assertion_kind: "SUBJECT_DIRECT",
            statement: opts.claimStatement,
            review_state: opts.claimReviewState,
          })
          .returning("id")
          .executeTakeFirstOrThrow();

        await tx
          .insertInto("claim_evidence")
          .values({
            workspace_id: workspaceId,
            claim_id: claim.id,
            segment_id: segment.id,
            role: "supports",
            quote: opts.text,
          })
          .execute();

        return { assetId: asset.id, claimId: claim.id };
      };

      const s1 = await seedStory({
        title: `Story One ${run}`,
        text: "I walked along the canal every morning in 1972.",
        state: "APPROVED",
        ageSeconds: 40,
        claimStatement: "Walked along the canal every morning in 1972.",
        claimReviewState: "APPROVED",
      });
      const s2 = await seedStory({
        title: `Story Two ${run}`,
        text: "My grandfather carved wooden flutes from bamboo.",
        state: "APPROVED",
        ageSeconds: 30,
        claimStatement: "Grandfather carved wooden flutes from bamboo.",
        claimReviewState: "APPROVED",
      });
      const s3 = await seedStory({
        title: `Story Three ${run}`,
        text: "We celebrated the harvest with lantern boats.",
        state: "APPROVED",
        ageSeconds: 20,
        claimStatement: "Celebrated the harvest with lantern boats.",
        claimReviewState: "APPROVED",
      });
      const s4 = await seedStory({
        title: `Story Four Review ${run}`,
        text: "A waiting memory ready for steward review.",
        state: "REVIEW_REQUIRED",
        ageSeconds: 10,
        claimStatement: "Waiting memory ready for steward review.",
        claimReviewState: "PENDING",
      });

      assetApproved1 = s1.assetId;
      assetApproved2 = s2.assetId;
      assetApproved3 = s3.assetId;
      assetReview = s4.assetId;
      claim1Id = s1.claimId;
      claim2Id = s2.claimId;
      reviewClaimId = s4.claimId;
    });
  }, 120_000);

  afterAll(async () => {
    await db?.closeDb();
  });

  it("paginates getStoryDesk with limit/offset/hasMore/nextOffset and exposes restrictable approved claims", async () => {
    const ownerActor = { accountId: owner };

    // Page 1: limit=2, offset=0 -> newest 2 stories (assetReview, assetApproved3), hasMore=true, nextOffset=2
    const page1 = await services.getStoryDesk(ownerActor, subjectId, { limit: 2, offset: 0 });
    expect(page1.stories).toHaveLength(2);
    expect(page1.stories.map((s) => s.assetId)).toEqual([assetReview, assetApproved3]);
    expect(page1.hasMore).toBe(true);
    expect(page1.nextOffset).toBe(2);
    expect(page1.counts).toMatchObject({ kept: 3, ready: 1 });
    expect(page1.privateFacts).toBe(0);

    // Approved story on page 1 exposes its approved claim with canRestrict: true.
    const keptOnPage1 = page1.stories.find((s) => s.assetId === assetApproved3);
    expect(keptOnPage1?.phase).toBe("kept");
    expect(keptOnPage1?.claims).toHaveLength(1);
    expect(keptOnPage1?.claims?.[0]).toMatchObject({
      state: "APPROVED",
      canRestrict: true,
    });

    // Page 2: limit=2, offset=2 -> remaining 2 stories (assetApproved2, assetApproved1), hasMore=false, nextOffset=null
    const page2 = await services.getStoryDesk(ownerActor, subjectId, { limit: 2, offset: 2 });
    expect(page2.stories).toHaveLength(2);
    expect(page2.stories.map((s) => s.assetId)).toEqual([assetApproved2, assetApproved1]);
    expect(page2.hasMore).toBe(false);
    expect(page2.nextOffset).toBeNull();

    const kept1 = page2.stories.find((s) => s.assetId === assetApproved1);
    expect(kept1?.claims).toEqual([
      {
        id: claim1Id,
        text: "Walked along the canal every morning in 1972.",
        state: "APPROVED",
        canRestrict: true,
      },
    ]);
  });

  it("restricts an approved claim via hideStoryClaim, bumps policy_epoch in the same transaction, and refuses VIEWER", async () => {
    // VIEWER cannot restrict claims.
    await expect(
      services.hideStoryClaim({ accountId: viewer }, claim1Id, { subjectId }),
    ).rejects.toMatchObject({ code: "forbidden", message: "role_insufficient" });

    const epochBefore = await epochOf();
    const restricted = await services.hideStoryClaim(
      { accountId: owner },
      claim1Id,
      { subjectId, note: "keeper requested privacy" },
      { idempotencyKey: helpers.idemKey() },
    );

    expect(restricted).toEqual({ claimId: claim1Id, reviewState: "RESTRICTED" });

    const epochAfter = await epochOf();
    expect(epochAfter).toBeGreaterThan(epochBefore);

    // Verify Postgres claim state + audit event recorded with the bumped policy_epoch.
    const claimRow = await db.withOwner((tx) =>
      tx.selectFrom("claims").select(["id", "review_state"]).where("id", "=", claim1Id).executeTakeFirstOrThrow(),
    );
    expect(claimRow.review_state).toBe("RESTRICTED");

    const auditRow = await db.withOwner((tx) =>
      tx
        .selectFrom("audit_events")
        .select(["action", "target_id", "policy_epoch"])
        .where("workspace_id", "=", workspaceId)
        .where("action", "=", "claim.restrict")
        .where("target_id", "=", claim1Id)
        .executeTakeFirst(),
    );
    expect(auditRow).toBeTruthy();
    expect(Number(auditRow!.policy_epoch)).toBe(epochAfter);

    // Story desk now reflects privateFacts=1 and canRestrict=false on the restricted claim.
    const deskAfter = await services.getStoryDesk({ accountId: owner }, subjectId, { limit: 10, offset: 0 });
    expect(deskAfter.privateFacts).toBe(1);
    const story1 = deskAfter.stories.find((s) => s.assetId === assetApproved1);
    expect(story1?.claims).toEqual([
      {
        id: claim1Id,
        text: "Walked along the canal every morning in 1972.",
        state: "RESTRICTED",
        canRestrict: false,
      },
    ]);
  });

  it("refuses addStory, decideStory, and hideStoryClaim when the memorial is FROZEN and when DELETION_PENDING", async () => {
    const ownerActor = { accountId: owner };

    // Transition memorial ENROLLED -> FROZEN.
    const frozen = await services.transitionSubject(ownerActor, { subjectId, event: "freeze" });
    expect(frozen.lifecycleState).toBe("FROZEN");

    await expect(
      services.addStory(ownerActor, {
        workspaceId,
        subjectId,
        text: "Must be rejected while subject is frozen.",
        language: "en",
        authorship: "SUBJECT",
        audienceId: null,
        rightsAssertion: "The keeper confirmed these words may be kept for the family.",
        origin: "TYPED",
        sourceDatePrecision: "UNKNOWN",
      }),
    ).rejects.toMatchObject({ code: "forbidden", message: "subject_frozen" });

    await expect(
      services.decideStory(ownerActor, {
        workspaceId,
        subjectId,
        assetId: assetReview,
        approveText: true,
        claims: [{ claimId: reviewClaimId, decision: "APPROVE" }],
      }),
    ).rejects.toMatchObject({ code: "forbidden", message: "subject_frozen" });

    await expect(
      services.hideStoryClaim(ownerActor, claim2Id, { subjectId }),
    ).rejects.toMatchObject({ code: "forbidden", message: "subject_frozen" });

    // Confirm claim2Id was NOT modified while FROZEN.
    const claim2WhileFrozen = await db.withOwner((tx) =>
      tx.selectFrom("claims").select("review_state").where("id", "=", claim2Id).executeTakeFirstOrThrow(),
    );
    expect(claim2WhileFrozen.review_state).toBe("APPROVED");

    // Transition memorial FROZEN -> DELETION_PENDING.
    const deleting = await services.transitionSubject(ownerActor, { subjectId, event: "request_deletion" });
    expect(deleting.lifecycleState).toBe("DELETION_PENDING");

    await expect(
      services.addStory(ownerActor, {
        workspaceId,
        subjectId,
        text: "Must be rejected while deletion is pending.",
        language: "en",
        authorship: "SUBJECT",
        audienceId: null,
        rightsAssertion: "The keeper confirmed these words may be kept for the family.",
        origin: "TYPED",
        sourceDatePrecision: "UNKNOWN",
      }),
    ).rejects.toMatchObject({ code: "forbidden", message: "subject_deletion_pending" });

    await expect(
      services.decideStory(ownerActor, {
        workspaceId,
        subjectId,
        assetId: assetReview,
        approveText: true,
        claims: [{ claimId: reviewClaimId, decision: "APPROVE" }],
      }),
    ).rejects.toMatchObject({ code: "forbidden", message: "subject_deletion_pending" });

    await expect(
      services.hideStoryClaim(ownerActor, claim2Id, { subjectId }),
    ).rejects.toMatchObject({ code: "forbidden", message: "subject_deletion_pending" });

    const claim2WhileDeleting = await db.withOwner((tx) =>
      tx.selectFrom("claims").select("review_state").where("id", "=", claim2Id).executeTakeFirstOrThrow(),
    );
    expect(claim2WhileDeleting.review_state).toBe("APPROVED");
  });
});
