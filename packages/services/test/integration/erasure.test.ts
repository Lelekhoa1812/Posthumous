import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { withStorageScopePrefix } from "@posthumous/store-scope";
import type { ErasureStorageDeleter, ErasureStorageLister, ErasureVoiceRemover } from "../../src/index";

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
const SUBJECT_DISPLAY_NAME = `Erasure Fixture ${run}`;

/**
 * End-to-end erasure DAG integration tests against the real Neon test branch (migration 0040 definer functions + RLS).
 *
 * External voice provider and object-storage calls are replaced with named test-only mock adapters (AGENTS.md
 * Invariant 8), so zero Fish Audio or S3 network requests are ever made. All request and worker operations run under
 * `withActor` / `withJob` (Invariant 1); `withOwner` is used only to inspect append-only compliance invariants and
 * seeded database state.
 */
describe.skipIf(!runIntegration)("subject erasure DAG (migration 0040, test branch)", () => {
  let services: typeof import("../../src/index");
  let helpers: typeof import("./helpers");
  let db: typeof import("@posthumous/db");

  let owner: string;
  let listener: string;
  let stranger: string;
  let workspaceId: string;
  let subjectId: string;
  let replicaId: string;
  let blobId: string;
  let blobObjectKey: string;
  let sampleObjectKey: string;
  let extraPrefixedKey: string;

  beforeAll(async () => {
    helpers = await import("./helpers");
    db = await import("@posthumous/db");
    services = await import("../../src/index");

    helpers.installStepUpMock();
    owner = await helpers.fixtureAccount(helpers.fixtureIdent("erase-owner", run));
    listener = await helpers.fixtureAccount(helpers.fixtureIdent("erase-listener", run));
    stranger = await helpers.fixtureAccount(helpers.fixtureIdent("erase-stranger", run));
    await helpers.attestAdult(owner);
    await helpers.attestAdult(listener);
    await helpers.attestAdult(stranger);

    // Owner creates the memorial BEFORE receiving a step-up grant so test 1 verifies step_up_required cleanly.
    const memorial = await services.createMemorial(
      { accountId: owner },
      { displayName: SUBJECT_DISPLAY_NAME, locale: "en", kind: "self", deathConfirmed: false, adultConfirmed: true },
    );
    subjectId = memorial.subjectId;
    workspaceId = memorial.workspaceId;

    // Grant fresh step-up to listener and stranger so their refusal is strictly ABAC forbidden / non-member, not step-up.
    await helpers.grantStepUp(listener);
    await helpers.grantStepUp(stranger);
  }, 180_000);

  afterEach(() => {
    services?.configureErasureRuntimeForTests(null);
  });

  afterAll(async () => {
    services?.configureErasureRuntimeForTests(null);
    await db?.closeDb();
  });

  /** Seeds an ACTIVE voice replica, voice sample, blob, and asset under the owner's actor session for DAG verification. */
  async function seedSubjectFixtures(): Promise<void> {
    for (const decision of ["PENDING", "VERIFIED", "ACTIVE"] as const) {
      await services.recordConsentEvent(
        { accountId: owner },
        { subjectId, purpose: "voice_replica", version: 1, decision, policyVersion: "pilot-2026-12" },
      );
    }

    blobObjectKey = withStorageScopePrefix(`ws/${workspaceId}/originals/fixture-erasure-${run}.txt`);
    sampleObjectKey = withStorageScopePrefix(`ws/${workspaceId}/voice/${subjectId}/fixture-sample-${run}.wav`);
    extraPrefixedKey = withStorageScopePrefix(`ws/${workspaceId}/subjects/${subjectId}/cache/fixture-extra-${run}.mp3`);

    await db.withActor({ accountId: owner }, async (tx) => {
      // Seed an ACTIVE voice replica through valid replicas_guard transitions.
      const insertedReplica = await tx
        .insertInto("replicas")
        .values({
          workspace_id: workspaceId,
          subject_id: subjectId,
          modality: "VOICE",
          provider_id: "fish_audio",
          consent_version: 1,
          display_name: "Fixture Erasure Voice",
          language: "en",
          created_by: owner,
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      replicaId = insertedReplica.id;

      const move = (state: string, patch: Record<string, unknown> = {}) =>
        tx.updateTable("replicas").set({ state, ...patch }).where("id", "=", replicaId).execute();
      await move("ELIGIBILITY_PENDING");
      await move("PROVISIONING");
      await move("VALIDATING", { opaque_provider_ref: `fish_audio:000000000000:fixture-erase-${run}` });
      await move("APPROVED");
      await move("ACTIVE");

      // Seed a voice_samples row referencing sampleObjectKey.
      await tx
        .insertInto("voice_samples")
        .values({
          workspace_id: workspaceId,
          subject_id: subjectId,
          replica_id: replicaId,
          uploaded_by: owner,
          source: "UPLOADED",
          object_key: sampleObjectKey,
          sha256: "a".repeat(64),
          bytes: 4096,
          duration_ms: 1500,
          sample_rate: 24_000,
          metrics: {},
        })
        .execute();

      // Seed a blob + asset referencing blobObjectKey.
      const insertedBlob = await tx
        .insertInto("blobs")
        .values({
          workspace_id: workspaceId,
          bucket: "fixture-erasure-bucket",
          object_key: blobObjectKey,
          mime: "text/plain",
          size_bytes: 128,
          state: "AVAILABLE",
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      blobId = insertedBlob.id;

      // A committed answer with a rating: feedback rows must not block the purge of the conversation (0054, 0058).
      const subject = await tx.selectFrom("subjects").select("policy_epoch").where("id", "=", subjectId).executeTakeFirstOrThrow();
      const session = await tx
        .insertInto("sessions")
        .values({
          workspace_id: workspaceId,
          subject_id: subjectId,
          viewer_id: owner,
          policy_epoch: subject.policy_epoch,
          requested_mode: "MEMORIAL_TEXT",
          effective_mode: "MEMORIAL_TEXT",
          expires_at: new Date(Date.now() + 3_600_000),
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      ratedRequestId = `req-erase-rated-${run}`;
      await tx
        .insertInto("turns")
        .values({
          workspace_id: workspaceId,
          session_id: session.id,
          seq: 1,
          request_id: ratedRequestId,
          generation_id: 1,
          input_text: "Tell me a story",
          response_class: "ANSWER",
          policy_epoch: subject.policy_epoch,
          state: "COMMITTED",
          committed_at: new Date(),
        })
        .execute();
      ratedSessionId = session.id;

      await tx
        .insertInto("assets")
        .values({
          workspace_id: workspaceId,
          subject_id: subjectId,
          uploader_id: owner,
          kind: "TEXT",
          original_blob_id: blobId,
          source_origin: "FIXTURE",
          original_filename: `fixture-${run}.txt`,
          rights_assertion: "SELF_OWNED",
          state: "APPROVED",
        })
        .execute();
    });
  }

  let ratedSessionId: string;
  let ratedRequestId: string;
  let erasureRequestId: string;
  let requestPolicyEpoch: number;

  it("rejects requestSubjectErasure without fresh step-up and rejects non-owner/listener with forbidden", async () => {
    // Owner has no step-up grant yet -> must fail closed with step_up_required.
    await expect(
      services.requestSubjectErasure({ accountId: owner }, { subjectId }),
    ).rejects.toMatchObject({ code: "step_up_required", message: "step_up_required" });

    // Grant owner step-up and invite a VIEWER listener onto the memorial.
    await helpers.grantStepUp(owner);
    const audienceId = await db.withActor({ accountId: owner }, async (tx) => {
      const row = await tx
        .insertInto("audiences")
        .values({ workspace_id: workspaceId, subject_id: subjectId, name: `family-${run}` })
        .returning("id")
        .executeTakeFirstOrThrow();
      return row.id;
    });

    const invitation = await services.createFamilyInvitation(
      { accountId: owner },
      {
        subjectId,
        audienceId,
        inviteLabel: "Listener Fixture",
        allowTalk: true,
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      },
    );
    await services.acceptFamilyInvitation(
      { accountId: listener },
      { token: invitation.token!, confirmAdult: true, disclosureVersion: "listener-ai-disclosure-2026-12" },
    );

    // Listener (VIEWER) with a fresh step-up grant must be rejected with ABAC forbidden.
    await expect(
      services.requestSubjectErasure({ accountId: listener }, { subjectId }),
    ).rejects.toMatchObject({ code: "forbidden", message: "role_insufficient" });

    await expect(services.listSubjectErasures({ accountId: listener }, subjectId)).rejects.toMatchObject({
      code: "forbidden",
    });

    // Stranger with no seat on the workspace must also be rejected.
    await expect(
      services.requestSubjectErasure({ accountId: stranger }, { subjectId }),
    ).rejects.toBeInstanceOf(services.ServiceError);
  });

  it("with fresh step-up creates erasure request + 4 ordered tasks, bumps policy_epoch, and enforces 0040 RLS", async () => {
    await seedSubjectFixtures();
    await services.recordTurnFeedback({ accountId: owner }, { sessionId: ratedSessionId, requestId: ratedRequestId, rating: "HELPFUL" });

    const epochBefore = await db.withActor({ accountId: owner }, async (tx) => {
      const row = await tx.selectFrom("subjects").select("policy_epoch").where("id", "=", subjectId).executeTakeFirstOrThrow();
      return Number(row.policy_epoch);
    });

    const created = await services.requestSubjectErasure(
      { accountId: owner },
      { subjectId, reason: "integration verification" },
    );
    erasureRequestId = created.erasureRequestId;
    requestPolicyEpoch = created.policyEpoch;

    expect(created).toMatchObject({
      subjectId,
      state: "PENDING",
    });
    expect(created.erasureRequestId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(created.policyEpoch).toBeGreaterThan(epochBefore);

    // A duplicate active erasure request must be rejected with conflict.
    await expect(
      services.requestSubjectErasure({ accountId: owner }, { subjectId }),
    ).rejects.toMatchObject({ code: "conflict", message: "erasure_in_progress" });

    // Status listing exposes the PENDING request with all 4 stages in canonical order.
    const listed = await services.listSubjectErasures({ accountId: owner }, subjectId);
    expect(listed).toHaveLength(1);
    const view = listed[0]!;
    expect(view).toMatchObject({
      id: erasureRequestId,
      subjectId,
      scope: "SUBJECT",
      state: "PENDING",
      completedAt: null,
    });
    expect(view.tasks.map((t) => t.stage)).toEqual([...services.ERASURE_TASK_ORDER]);
    expect(view.tasks.every((t) => t.state === "PENDING" && t.attempts === 0)).toBe(true);

    // Subject moved to DELETION_PENDING in the same transaction.
    const subjectRow = await db.withActor({ accountId: owner }, (tx) =>
      tx.selectFrom("subjects").select(["lifecycle_state", "policy_epoch"]).where("id", "=", subjectId).executeTakeFirstOrThrow(),
    );
    expect(subjectRow.lifecycle_state).toBe("DELETION_PENDING");
    expect(Number(subjectRow.policy_epoch)).toBe(created.policyEpoch);

    // Migration 0040 least-privilege guards: posthumous_app cannot execute worker-only definer helpers or mutate rows directly.
    await expect(
      db.withActor({ accountId: owner }, (tx) =>
        db.sql`select * from app.claim_erasure_request(${erasureRequestId}::uuid)`.execute(tx),
      ),
    ).rejects.toThrow(/permission denied/i);

    await expect(
      db.withActor({ accountId: owner }, (tx) =>
        tx.updateTable("erasure_requests").set({ state: "COMPLETED" }).where("id", "=", erasureRequestId).execute(),
      ),
    ).rejects.toThrow(/permission denied/i);

    await expect(
      db.withActor({ accountId: owner }, (tx) =>
        tx
          .insertInto("deletion_ledger")
          .values({ workspace_id: workspaceId, subject_id: subjectId, target_type: "SUBJECT", target_id: subjectId })
          .execute(),
      ),
    ).rejects.toThrow(/permission denied/i);
  });

  it("halts fail-closed on storage_objects failure, then resumes cleanly on retry through DELETED + deletion_ledger", async () => {
    const mockVoiceRemoved: string[] = [];
    const mockRemoveVoiceReplica: ErasureVoiceRemover = async (input) => {
      mockVoiceRemoved.push(input.replicaId);
    };

    const mockListStorageObjects: ErasureStorageLister = async ({ prefix }) => {
      if (prefix.includes(`/subjects/${subjectId}/`)) {
        return [{ key: extraPrefixedKey }];
      }
      return [];
    };

    // First attempt: simulate a storage outage on blobObjectKey so stage 2 fails closed.
    const mockDeletedAttempt1: string[] = [];
    const mockFailingDeleteStorageObject: ErasureStorageDeleter = async (input) => {
      if (input.key === blobObjectKey) {
        throw new Error("mock storage outage");
      }
      mockDeletedAttempt1.push(input.key);
    };

    const failedRun = await services.runErasureDag(erasureRequestId, {
      removeVoiceReplica: mockRemoveVoiceReplica,
      listStorageObjects: mockListStorageObjects,
      deleteStorageObject: mockFailingDeleteStorageObject,
    });

    expect(failedRun).toEqual({
      status: "FAILED",
      erasureRequestId,
      subjectId,
      failedStage: "storage_objects",
      errorCode: "storage_delete_failed",
      deletedObjects: mockDeletedAttempt1.length,
      deletedReplicas: 1,
    });
    expect(mockVoiceRemoved).toEqual([replicaId]);

    // Verify fail-closed state in Postgres: voice_replicas COMPLETED, storage_objects FAILED, downstream untouched.
    const afterFail = (await services.listSubjectErasures({ accountId: owner }, subjectId))[0]!;
    expect(afterFail.state).toBe("FAILED");
    expect(afterFail.completedAt).toBeNull();
    expect(afterFail.tasks.map((t) => ({ stage: t.stage, state: t.state, attempts: t.attempts }))).toEqual([
      { stage: "voice_replicas", state: "COMPLETED", attempts: 1 },
      { stage: "storage_objects", state: "FAILED", attempts: 1 },
      { stage: "postgres_records", state: "PENDING", attempts: 0 },
      { stage: "deletion_ledger", state: "PENDING", attempts: 0 },
    ]);

    // Voice replica was purged at stage 1, while subject stays DELETION_PENDING and Postgres content + ledger are untouched.
    const replicaAfterFail = await db.withActor({ accountId: owner }, (tx) =>
      tx.selectFrom("replicas").select(["state", "opaque_provider_ref"]).where("id", "=", replicaId).executeTakeFirstOrThrow(),
    );
    expect(replicaAfterFail).toEqual({ state: "DELETED", opaque_provider_ref: null });

    const subjectAfterFail = await db.withActor({ accountId: owner }, (tx) =>
      tx.selectFrom("subjects").select("lifecycle_state").where("id", "=", subjectId).executeTakeFirstOrThrow(),
    );
    expect(subjectAfterFail.lifecycle_state).toBe("DELETION_PENDING");

    const intactAssets = await db.withActor({ accountId: owner }, (tx) =>
      tx.selectFrom("assets").select("id").where("subject_id", "=", subjectId).execute(),
    );
    expect(intactAssets).toHaveLength(1);

    const ledgerBeforeRetry = await db.withActor({ accountId: owner }, (tx) =>
      tx.selectFrom("deletion_ledger").select("id").where("subject_id", "=", subjectId).execute(),
    );
    expect(ledgerBeforeRetry).toHaveLength(0);

    // Second attempt (in-place retry via migration 0042): app.claim_erasure_request claims the FAILED request
    // directly without manually re-queuing to PENDING; storage succeeds and voice_replicas is skipped as COMPLETED.
    const mockDeletedRetry: string[] = [];
    const mockDeleteStorageObject: ErasureStorageDeleter = async (input) => {
      mockDeletedRetry.push(input.key);
    };

    const completedRun = await services.runErasureDag(erasureRequestId, {
      removeVoiceReplica: mockRemoveVoiceReplica,
      listStorageObjects: mockListStorageObjects,
      deleteStorageObject: mockDeleteStorageObject,
    });

    expect(completedRun.status).toBe("COMPLETED");
    if (completedRun.status !== "COMPLETED") throw new Error("expected COMPLETED erasure run");
    expect(completedRun.erasureRequestId).toBe(erasureRequestId);
    expect(completedRun.subjectId).toBe(subjectId);
    // Stage 1 was skipped on retry so removeVoiceReplica was NOT invoked a second time,
    // while its durable deleted_count (1) is preserved across the retry (Migration 0046).
    expect(completedRun.deletedReplicas).toBe(1);
    expect(mockVoiceRemoved).toEqual([replicaId]);
    expect(completedRun.deletedObjects).toBe(3);
    expect(new Set(mockDeletedRetry)).toEqual(new Set([blobObjectKey, sampleObjectKey, extraPrefixedKey]));
    expect(completedRun.policyEpoch).toBeGreaterThan(requestPolicyEpoch);

    // Stewards can still inspect deletion status after DELETED; all 4 tasks are COMPLETED.
    const afterComplete = (await services.listSubjectErasures({ accountId: owner }, subjectId))[0]!;
    expect(afterComplete.state).toBe("COMPLETED");
    expect(afterComplete.completedAt).not.toBeNull();
    expect(afterComplete.tasks.map((t) => ({ stage: t.stage, state: t.state }))).toEqual([
      { stage: "voice_replicas", state: "COMPLETED" },
      { stage: "storage_objects", state: "COMPLETED" },
      { stage: "postgres_records", state: "COMPLETED" },
      { stage: "deletion_ledger", state: "COMPLETED" },
    ]);
    expect(afterComplete.tasks.find((t) => t.stage === "storage_objects")?.attempts).toBe(2);

    // Subject transitioned DELETION_PENDING -> DELETED, and content tables were purged while blobs were marked PURGED.
    const finalSubject = await db.withActor({ accountId: owner }, (tx) =>
      tx.selectFrom("subjects").select(["lifecycle_state", "policy_epoch"]).where("id", "=", subjectId).executeTakeFirstOrThrow(),
    );
    expect(finalSubject.lifecycle_state).toBe("DELETED");
    expect(Number(finalSubject.policy_epoch)).toBe(completedRun.policyEpoch);

    const remainingAssets = await db.withActor({ accountId: owner }, (tx) =>
      tx.selectFrom("assets").select("id").where("subject_id", "=", subjectId).execute(),
    );
    const remainingSamples = await db.withActor({ accountId: owner }, (tx) =>
      tx.selectFrom("voice_samples").select("id").where("subject_id", "=", subjectId).execute(),
    );
    const blobAfter = await db.withActor({ accountId: owner }, (tx) =>
      tx.selectFrom("blobs").select("state").where("id", "=", blobId).executeTakeFirstOrThrow(),
    );
    expect(remainingAssets).toEqual([]);
    expect(remainingSamples).toEqual([]);
    expect(blobAfter.state).toBe("PURGED");

    // Verify immutable non-content deletion_ledger row (counts and UUIDs only — Invariant 7).
    const ledgerResult = await db.withActor({ accountId: owner }, (tx) =>
      db.sql<{
        id: string;
        workspace_id: string;
        subject_id: string | null;
        target_type: string;
        target_id: string;
        erasure_request_id: string | null;
        deleted_objects: number;
        deleted_replicas: number;
      }>`
        select id, workspace_id, subject_id, target_type, target_id, erasure_request_id, deleted_objects, deleted_replicas
        from deletion_ledger
        where target_type = 'SUBJECT' and target_id = ${subjectId}::uuid
      `.execute(tx),
    );
    expect(ledgerResult.rows).toHaveLength(1);
    const ledgerRow = ledgerResult.rows[0]!;
    expect(ledgerRow).toMatchObject({
      workspace_id: workspaceId,
      subject_id: subjectId,
      target_type: "SUBJECT",
      target_id: subjectId,
      erasure_request_id: erasureRequestId,
      deleted_objects: 3,
      deleted_replicas: 1,
    });
    expect(JSON.stringify(ledgerRow)).not.toContain(SUBJECT_DISPLAY_NAME);

    // Migration 0046: erasure_requests.reason was persisted and residual invitation PII was scrubbed.
    const reqAndInv = await db.withOwner(async (tx) => {
      const reqRow = await tx
        .selectFrom("erasure_requests")
        .select(["reason"])
        .where("id", "=", erasureRequestId)
        .executeTakeFirstOrThrow();
      const invRows = await tx
        .selectFrom("invitations")
        .select(["invited_email", "invite_label"])
        .where("subject_id", "=", subjectId)
        .execute();
      return { reqRow, invRows };
    });
    expect(reqAndInv.reqRow.reason).toBe("integration verification");
    expect(reqAndInv.invRows.length).toBeGreaterThan(0);
    expect(reqAndInv.invRows.every((row) => row.invited_email === null && row.invite_label === null)).toBe(true);

    // Append-only trigger prevents UPDATE or DELETE on deletion_ledger even under owner connection.
    await expect(
      db.withOwner((tx) => tx.deleteFrom("deletion_ledger").where("id", "=", ledgerRow.id).execute()),
    ).rejects.toThrow();
  });

  it("returns SKIPPED idempotently when re-running runErasureDag on a COMPLETED request", async () => {
    let voiceCalled = 0;
    let storageCalled = 0;

    const mockVoiceRemover: ErasureVoiceRemover = async () => {
      voiceCalled += 1;
    };
    const mockStorageDeleter: ErasureStorageDeleter = async () => {
      storageCalled += 1;
    };
    const mockStorageLister: ErasureStorageLister = async () => {
      storageCalled += 1;
      return [];
    };

    const skipped = await services.runErasureDag(erasureRequestId, {
      removeVoiceReplica: mockVoiceRemover,
      deleteStorageObject: mockStorageDeleter,
      listStorageObjects: mockStorageLister,
    });

    expect(skipped).toEqual({ status: "SKIPPED", erasureRequestId });
    expect(voiceCalled).toBe(0);
    expect(storageCalled).toBe(0);
  });

  it("reclaims stuck PENDING (>5 min) and stale RUNNING (>20 min) erasure requests via due_retryable_erasure_requests & claim_erasure_request", async () => {
    // Create two fresh fixture subjects to test stuck PENDING and stale RUNNING reclaim cleanly.
    const mPending = await services.createMemorial(
      { accountId: owner },
      { displayName: `Stuck Pending ${run}`, locale: "en", kind: "self", deathConfirmed: false, adultConfirmed: true },
    );
    const mRunning = await services.createMemorial(
      { accountId: owner },
      { displayName: `Stale Running ${run}`, locale: "en", kind: "self", deathConfirmed: false, adultConfirmed: true },
    );

    const reqPending = await services.requestSubjectErasure({ accountId: owner }, { subjectId: mPending.subjectId });
    const reqRunning = await services.requestSubjectErasure({ accountId: owner }, { subjectId: mRunning.subjectId });

    // Backdate PENDING request > 5 minutes and mark RUNNING request stale > 20 minutes. The function returns the 100
    // oldest only and the shared test branch keeps stale rows from earlier runs, so both are dated far in the past.
    await db.withOwner(async (tx) => {
      await db.sql`
        update public.erasure_requests
        set created_at = now() - interval '10 years',
            updated_at = now() - interval '10 years'
        where id = ${reqPending.erasureRequestId}::uuid
      `.execute(tx);

      await db.sql`
        update public.erasure_requests
        set state = 'RUNNING',
            started_at = now() - interval '10 years',
            updated_at = now() - interval '10 years'
        where id = ${reqRunning.erasureRequestId}::uuid
      `.execute(tx);
    });

    const due = await db.withJob({ workspaceId: "00000000-0000-0000-0000-000000000000" }, async (tx) => {
      const res = await db.sql<{ request_id: string; state: string }>`
        select request_id, state from app.due_retryable_erasure_requests(100, 5, 5)
      `.execute(tx);
      return res.rows;
    });

    expect(due).toContainEqual({ request_id: reqPending.erasureRequestId, state: "PENDING" });
    expect(due).toContainEqual({ request_id: reqRunning.erasureRequestId, state: "RUNNING" });

    const noopRuntime = {
      removeVoiceReplica: async () => undefined,
      listStorageObjects: async () => [],
      deleteStorageObject: async () => undefined,
    };

    const resPending = await services.runErasureDag(reqPending.erasureRequestId, noopRuntime);
    const resRunning = await services.runErasureDag(reqRunning.erasureRequestId, noopRuntime);

    expect(resPending.status).toBe("COMPLETED");
    expect(resRunning.status).toBe("COMPLETED");
  });

  it("heartbeat (0048) refreshes a RUNNING request, so a live worker is never reclaimed; it never touches PENDING or other workspaces", async () => {
    const m = await services.createMemorial(
      { accountId: owner },
      { displayName: `Heartbeat ${run}`, locale: "en", kind: "self", deathConfirmed: false, adultConfirmed: true },
    );
    const req = await services.requestSubjectErasure({ accountId: owner }, { subjectId: m.subjectId });

    const ws = await db.withOwner(async (tx) => {
      const row = await db.sql<{ workspace_id: string }>`
        select workspace_id from public.erasure_requests where id = ${req.erasureRequestId}::uuid
      `.execute(tx);
      return row.rows[0]!.workspace_id;
    });
    const touch = (state: "PENDING" | "RUNNING") =>
      db.withJob({ workspaceId: ws }, async (tx) => {
        const res = await db.sql<{ touched: boolean }>`select app.touch_erasure_request(${req.erasureRequestId}::uuid) as touched`.execute(tx);
        return res.rows[0]?.touched ?? null;
      }).then((v) => ({ state, v }));

    // PENDING requests are not touched: the heartbeat never changes state or masks a stuck claim.
    expect((await touch("PENDING")).v).toBe(false);

    // A RUNNING request that went quiet 25 minutes ago is refreshed to now, so it leaves the stale-reclaim window.
    await db.withOwner(async (tx) => {
      await db.sql`
        update public.erasure_requests
        set state = 'RUNNING', started_at = now() - interval '30 minutes', updated_at = now() - interval '25 minutes'
        where id = ${req.erasureRequestId}::uuid
      `.execute(tx);
    });
    const before = await db.withOwner(async (tx) => {
      const r = await db.sql<{ stale: boolean }>`
        select updated_at < now() - interval '20 minutes' as stale from public.erasure_requests where id = ${req.erasureRequestId}::uuid
      `.execute(tx);
      return r.rows[0]?.stale;
    });
    expect(before).toBe(true);

    expect((await touch("RUNNING")).v).toBe(true);
    const after = await db.withOwner(async (tx) => {
      const r = await db.sql<{ stale: boolean }>`
        select updated_at < now() - interval '20 minutes' as stale from public.erasure_requests where id = ${req.erasureRequestId}::uuid
      `.execute(tx);
      return r.rows[0]?.stale;
    });
    expect(after).toBe(false);

    // A different workspace's worker cannot touch this request.
    const otherWs = "11111111-1111-4111-8111-111111111111";
    const crossTouch = await db.withJob({ workspaceId: otherWs }, async (tx) => {
      const res = await db.sql<{ touched: boolean }>`select app.touch_erasure_request(${req.erasureRequestId}::uuid) as touched`.execute(tx);
      return res.rows[0]?.touched;
    });
    expect(crossTouch).toBe(false);
  });
});
