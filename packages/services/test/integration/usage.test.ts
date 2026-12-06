import { randomUUID } from "node:crypto";
import { loadLimits } from "@posthumous/contracts";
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
const DISPLAY_NAME = `Usage Secret Name ${run}`;
const EMBED_MODEL = "nim-nemotron-3.5-embed-8b-2048";

/**
 * Live Neon test-branch integration suite for `getMemorialUsageSummary` (Wave 12B / Wave 14B).
 *
 * Verifies against real Postgres + forced RLS:
 * - Per-actor daily TTS allowance scoping (`speech_usage.account_id = actor.accountId`), even though RLS
 *   policy `app_select` exposes all workspace `speech_usage` rows to OWNER.
 * - Accurate archive, export, workflow_jobs, and erasure_requests metadata counts.
 * - Strict ABAC refusal for VIEWER (403) and non-members (404/403).
 * - Zero subject content or display names in the returned metadata summary (Invariant 7).
 */
describe.skipIf(!runIntegration)("memorial usage summary (Neon test branch)", () => {
  let services: typeof import("../../src/index");
  let db: typeof import("@posthumous/db");
  let helpers: typeof import("./helpers");

  let owner: string;
  let executor: string;
  let viewer: string;
  let stranger: string;
  let workspaceId: string;
  let subjectId: string;

  beforeAll(async () => {
    helpers = await import("./helpers");
    db = await import("@posthumous/db");
    services = await import("../../src/index");
    helpers.installStepUpMock();

    owner = await helpers.fixtureAccount(helpers.fixtureIdent("usage-owner", run));
    executor = await helpers.fixtureAccount(helpers.fixtureIdent("usage-executor", run));
    viewer = await helpers.fixtureAccount(helpers.fixtureIdent("usage-viewer", run));
    stranger = await helpers.fixtureAccount(helpers.fixtureIdent("usage-stranger", run));

    await helpers.attestAdult(owner);
    await helpers.attestAdult(executor);
    await helpers.attestAdult(viewer);
    await helpers.attestAdult(stranger);
    await helpers.grantStepUp(owner);

    const memorial = await services.createMemorial(
      { accountId: owner },
      { displayName: DISPLAY_NAME, locale: "en", kind: "self", deathConfirmed: false, adultConfirmed: true },
    );
    workspaceId = memorial.workspaceId;
    subjectId = memorial.subjectId;

    // Activate voice_replica consent so a valid ACTIVE voice replica can be seeded.
    for (const decision of ["PENDING", "VERIFIED", "ACTIVE"] as const) {
      await services.recordConsentEvent(
        { accountId: owner },
        { subjectId, purpose: "voice_replica", version: 1, decision, policyVersion: "pilot-2026-12" },
      );
    }

    // Seat an EXECUTOR (can call manage_access) and a VIEWER (cannot call manage_access).
    await db.withOwner(async (tx) => {
      await tx
        .insertInto("memberships")
        .values([
          {
            workspace_id: workspaceId,
            account_id: executor,
            subject_id: subjectId,
            role: "EXECUTOR",
            granted_by: owner,
            status: "ACTIVE",
          },
          {
            workspace_id: workspaceId,
            account_id: viewer,
            subject_id: subjectId,
            role: "VIEWER",
            granted_by: owner,
            status: "ACTIVE",
          },
        ])
        .execute();

      // Seed speech_usage rows for owner, executor, and viewer in the same workspace.
      // Owner today TTS: 40 + 35 = 75s (2 calls). Yesterday TTS (100s) and non-TTS stt_batch (20s) must be excluded.
      // Viewer today TTS: 240s (1 call) — visible to OWNER under RLS `app_select`, so SQL must filter by account_id!
      // Executor today TTS: 15s (1 call).
      await tx
        .insertInto("speech_usage")
        .values([
          {
            workspace_id: workspaceId,
            account_id: owner,
            provider: "fish_audio",
            key_fp: "0123456789ab",
            feature: "tts",
            units: "40",
            unit_kind: "audio_seconds",
            status: "OK",
            request_id: `usage-owner-1-${run}`,
          },
          {
            workspace_id: workspaceId,
            account_id: owner,
            provider: "fish_audio",
            key_fp: "0123456789ab",
            feature: "tts",
            units: "35",
            unit_kind: "audio_seconds",
            status: "OK",
            request_id: `usage-owner-2-${run}`,
          },
          {
            workspace_id: workspaceId,
            account_id: owner,
            provider: "fish_audio",
            key_fp: "0123456789ab",
            feature: "tts",
            units: "100",
            unit_kind: "audio_seconds",
            status: "OK",
            request_id: `usage-owner-old-${run}`,
            created_at: db.sql`now() - interval '2 days'`,
          },
          {
            workspace_id: workspaceId,
            account_id: owner,
            provider: "deepgram",
            key_fp: "0123456789ab",
            feature: "stt_batch",
            units: "20",
            unit_kind: "audio_seconds",
            status: "OK",
            request_id: `usage-owner-stt-${run}`,
          },
          {
            workspace_id: workspaceId,
            account_id: viewer,
            provider: "fish_audio",
            key_fp: "0123456789ab",
            feature: "tts",
            units: "240",
            unit_kind: "audio_seconds",
            status: "OK",
            request_id: `usage-viewer-1-${run}`,
          },
          {
            workspace_id: workspaceId,
            account_id: executor,
            provider: "fish_audio",
            key_fp: "0123456789ab",
            feature: "tts",
            units: "15",
            unit_kind: "audio_seconds",
            status: "OK",
            request_id: `usage-executor-1-${run}`,
          },
        ])
        .execute();

      // Seed 1 ACTIVE voice replica through valid replicas_guard transitions.
      const replica = await tx
        .insertInto("replicas")
        .values({
          workspace_id: workspaceId,
          subject_id: subjectId,
          modality: "VOICE",
          provider_id: "fish_audio",
          consent_version: 1,
          display_name: "Usage Fixture Voice",
          language: "en",
          created_by: owner,
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      const moveReplica = (state: string, patch: Record<string, unknown> = {}) =>
        tx.updateTable("replicas").set({ state, ...patch }).where("id", "=", replica.id).execute();
      await moveReplica("ELIGIBILITY_PENDING");
      await moveReplica("PROVISIONING");
      await moveReplica("VALIDATING", { opaque_provider_ref: `fish_audio:0123456789ab:usage-fixture-${run}` });
      await moveReplica("APPROVED");
      await moveReplica("ACTIVE");

      // Seed archive rows: 1 APPROVED + 1 REVIEW_REQUIRED asset; 1 APPROVED + 1 RESTRICTED claim; 1 PUBLISHED snapshot.
      await tx
        .insertInto("assets")
        .values([
          {
            workspace_id: workspaceId,
            subject_id: subjectId,
            uploader_id: owner,
            kind: "TEXT",
            source_origin: "FIXTURE",
            rights_assertion: "SELF_OWNED",
            state: "APPROVED",
          },
          {
            workspace_id: workspaceId,
            subject_id: subjectId,
            uploader_id: owner,
            kind: "TEXT",
            source_origin: "FIXTURE",
            rights_assertion: "SELF_OWNED",
            state: "REVIEW_REQUIRED",
          },
        ])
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

      await tx
        .insertInto("claims")
        .values([
          {
            workspace_id: workspaceId,
            subject_id: subjectId,
            subject_entity_id: selfEntity.id,
            predicate: "recounted_event",
            object_json: { value: "approved" },
            assertion_kind: "SUBJECT_DIRECT",
            statement: "Approved fixture claim.",
            review_state: "APPROVED",
          },
          {
            workspace_id: workspaceId,
            subject_id: subjectId,
            subject_entity_id: selfEntity.id,
            predicate: "recounted_event",
            object_json: { value: "restricted" },
            assertion_kind: "SUBJECT_DIRECT",
            statement: "Restricted fixture claim.",
            review_state: "RESTRICTED",
          },
        ])
        .execute();

      await tx
        .insertInto("snapshots")
        .values({
          workspace_id: workspaceId,
          subject_id: subjectId,
          version: 1,
          policy_version: "pilot-2026-12",
          status: "PUBLISHED",
          embedding_model_id: EMBED_MODEL,
          published_at: new Date(),
        })
        .execute();

      // Seed exports: 1 unexpired READY, 1 expired READY (excluded), 1 fresh REQUESTED, 1 FAILED (excluded).
      await tx
        .insertInto("exports")
        .values([
          {
            workspace_id: workspaceId,
            subject_id: subjectId,
            requester_id: owner,
            scope_manifest: {},
            state: "READY",
            policy_epoch: 1,
            bucket: "fixture-bucket",
            object_key: `fixture/usage-ready-${run}.zip`,
            byte_size: 100,
            sha256: "a".repeat(64),
            expires_at: db.sql`now() + interval '7 days'`,
            finished_at: db.sql`now()`,
          },
          {
            workspace_id: workspaceId,
            subject_id: subjectId,
            requester_id: owner,
            scope_manifest: {},
            state: "READY",
            policy_epoch: 1,
            bucket: "fixture-bucket",
            object_key: `fixture/usage-expired-${run}.zip`,
            byte_size: 100,
            sha256: "b".repeat(64),
            expires_at: db.sql`now() - interval '1 hour'`,
            finished_at: db.sql`now() - interval '8 days'`,
          },
          {
            workspace_id: workspaceId,
            subject_id: subjectId,
            requester_id: owner,
            scope_manifest: {},
            state: "REQUESTED",
            requested_policy_epoch: 1,
          },
          {
            workspace_id: workspaceId,
            subject_id: subjectId,
            requester_id: owner,
            scope_manifest: {},
            state: "FAILED",
            failure_code: "build_failed",
            finished_at: db.sql`now()`,
          },
        ])
        .execute();

      // Seed workflow_jobs: 1 PENDING + 1 RUNNING (= 2 pending), 1 FAILED_RETRYABLE + 1 DEAD_LETTER (= 2 failed), 1 SUCCEEDED.
      await tx
        .insertInto("workflow_jobs")
        .values([
          { workspace_id: workspaceId, subject_id: subjectId, type: "extract_claims", idempotency_key: `u-p1-${run}`, state: "PENDING" },
          { workspace_id: workspaceId, subject_id: subjectId, type: "extract_claims", idempotency_key: `u-r1-${run}`, state: "RUNNING" },
          { workspace_id: workspaceId, subject_id: subjectId, type: "extract_claims", idempotency_key: `u-f1-${run}`, state: "FAILED_RETRYABLE" },
          { workspace_id: workspaceId, subject_id: subjectId, type: "extract_claims", idempotency_key: `u-f2-${run}`, state: "DEAD_LETTER" },
          { workspace_id: workspaceId, subject_id: subjectId, type: "extract_claims", idempotency_key: `u-s1-${run}`, state: "SUCCEEDED" },
        ])
        .execute();

      // Seed an erasure_requests row (older COMPLETED, newer FAILED) so latestErasureState must be "FAILED".
      await tx
        .insertInto("erasure_requests")
        .values([
          {
            workspace_id: workspaceId,
            subject_id: subjectId,
            requester_id: owner,
            scope: "SUBJECT",
            target_id: subjectId,
            state: "COMPLETED",
            created_at: db.sql`now() - interval '2 hours'`,
            completed_at: db.sql`now() - interval '1 hour'`,
          },
          {
            workspace_id: workspaceId,
            subject_id: subjectId,
            requester_id: owner,
            scope: "SUBJECT",
            target_id: subjectId,
            state: "FAILED",
            created_at: db.sql`now()`,
          },
        ])
        .execute();
    });
  }, 120_000);

  afterAll(async () => {
    await db?.closeDb();
  });

  it("scopes daily voice usage strictly to the calling actor even when RLS exposes workspace rows to OWNER", async () => {
    // Prove RLS `app_select` on speech_usage does expose viewer & executor rows to OWNER — making the
    // `where account_id = actor.accountId` clause in getMemorialUsageSummary genuinely load-bearing!
    const visibleToOwner = await db.withActor({ accountId: owner }, (tx) =>
      tx
        .selectFrom("speech_usage")
        .select(["account_id", "units"])
        .where("workspace_id", "=", workspaceId)
        .where("feature", "=", "tts")
        .execute(),
    );
    const visibleAccounts = new Set(visibleToOwner.map((r) => r.account_id));
    expect(visibleAccounts.has(owner)).toBe(true);
    expect(visibleAccounts.has(viewer)).toBe(true);
    expect(visibleAccounts.has(executor)).toBe(true);

    const dailyLimitSeconds = loadLimits().limits.synthetic_voice_minutes_per_viewer_day * 60;

    // Owner sees ONLY owner's 75s today (2 calls), plus accurate archive & operational counts.
    const ownerSummary = await services.getMemorialUsageSummary({ accountId: owner }, { subjectId });
    expect(ownerSummary).toEqual({
      subjectId,
      voice: {
        usedSecondsToday: 75,
        dailyLimitSeconds,
        remainingSeconds: Math.max(0, dailyLimitSeconds - 75),
        callsToday: 2,
        activeReplicas: 1,
      },
      archive: {
        approvedStories: 1,
        approvedClaims: 1,
        publishedSnapshots: 1,
      },
      operations: {
        readyExports: 1,
        inFlightExports: 1,
        pendingJobs: 2,
        failedJobs: 2,
        latestErasureState: "FAILED",
      },
    });
    expect(JSON.stringify(ownerSummary)).not.toContain(DISPLAY_NAME);

    // Executor sees ONLY executor's 15s today (1 call), not owner's 75s or viewer's 240s.
    const executorSummary = await services.getMemorialUsageSummary({ accountId: executor }, { subjectId });
    expect(executorSummary.voice).toEqual({
      usedSecondsToday: 15,
      dailyLimitSeconds,
      remainingSeconds: Math.max(0, dailyLimitSeconds - 15),
      callsToday: 1,
      activeReplicas: 1,
    });
    expect(executorSummary.operations).toEqual(ownerSummary.operations);
  });

  it("refuses VIEWER with forbidden and non-members with not_found/forbidden", async () => {
    await expect(services.getMemorialUsageSummary({ accountId: viewer }, { subjectId })).rejects.toMatchObject({
      code: "forbidden",
      message: "role_insufficient",
    });

    await expect(services.getMemorialUsageSummary({ accountId: stranger }, { subjectId })).rejects.toSatisfy(
      (err: unknown) => err instanceof services.ServiceError && (err.code === "not_found" || err.code === "forbidden"),
    );
  });
});
