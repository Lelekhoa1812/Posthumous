import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const testUrl = process.env.NEON_POSTGRES_URL_TEST;
if (!testUrl) throw new Error("NEON_POSTGRES_URL_TEST is required for integration tests");
if (testUrl === process.env.NEON_POSTGRES_URL) throw new Error("integration tests must not target the primary branch");
process.env.NEON_POSTGRES_URL = testUrl;
delete process.env.NEON_POSTGRES_URL_DIRECT;

const { closeDb, resolveAccount, sql, withActor, withAnonymous, withJob, withOwner } = await import("../../src/index");
const { migrate } = await import("../../src/migrate");

const run = randomUUID().slice(0, 8);
const ident = (name: string) => ({ issuer: "fixture", sub: `${run}-${name}`, email: `${name}-${run}@example.test`, name });

let owner: string;
let viewer: string;
let contributor: string;
let ws: string;
let subj: string;
let audience: string;
let blobId: string;
let assetId: string;
let assetVersionId: string;
let uploadId: string;
let derivativeId: string;
let segmentId: string;
let entityId: string;
let claimId: string;
let eventId: string;
let publishedSnapId: string;
let draftSnapId: string;
let approvedPersonaId: string;
let draftPersonaId: string;
let jobId: string;
let reviewItemId: string;
let speakerClusterId: string;
let biometricRefId: string;
let captureSessionId: string;
let captureResponseId: string;

beforeAll(async () => {
  await migrate({ log: () => {} });
  owner = await resolveAccount(ident("rls46-owner"));
  viewer = await resolveAccount(ident("rls46-viewer"));
  contributor = await resolveAccount(ident("rls46-contrib"));

  ws = await withActor({ accountId: owner }, async (tx) =>
    (await sql<{ id: string }>`select app.create_workspace(${`RLS46 ${run}`}) as id`.execute(tx)).rows[0]!.id,
  );

  await withActor({ accountId: owner }, async (tx) => {
    subj = (
      await tx
        .insertInto("subjects")
        .values({ workspace_id: ws, display_name: `RLS46 ${run}`, is_fixture: true, owner_account_id: owner })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;
    audience = (
      await tx
        .insertInto("audiences")
        .values({ workspace_id: ws, subject_id: subj, name: `family-${run}` })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;

    await tx
      .insertInto("memberships")
      .values([
        { workspace_id: ws, account_id: viewer, subject_id: subj, role: "VIEWER", granted_by: owner },
        { workspace_id: ws, account_id: contributor, subject_id: subj, role: "CONTRIBUTOR", granted_by: owner },
      ])
      .execute();

    await tx
      .insertInto("audience_members")
      .values({ audience_id: audience, workspace_id: ws, account_id: viewer })
      .execute();

    blobId = (
      await tx
        .insertInto("blobs")
        .values({ workspace_id: ws, bucket: "test-bucket", object_key: `ws/${ws}/rls46-${run}.txt`, state: "AVAILABLE" })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;

    assetId = (
      await tx
        .insertInto("assets")
        .values({
          workspace_id: ws,
          subject_id: subj,
          uploader_id: owner,
          kind: "TEXT",
          original_blob_id: blobId,
          rights_assertion: "owner",
          audience_id: audience,
          state: "APPROVED",
          source_origin: "FIXTURE",
        })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;

    assetVersionId = (
      await tx
        .insertInto("asset_versions")
        .values({ workspace_id: ws, asset_id: assetId, version: 1, metadata_json: { title: "Story" } })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;

    uploadId = (
      await tx
        .insertInto("uploads")
        .values({
          workspace_id: ws,
          subject_id: subj,
          asset_id: assetId,
          blob_id: blobId,
          part_size_bytes: 1024,
          expected_bytes: 1024,
          declared_mime: "text/plain",
          created_by: owner,
          expires_at: new Date(Date.now() + 3_600_000),
        })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;

    derivativeId = (
      await tx
        .insertInto("derivatives")
        .values({
          workspace_id: ws,
          subject_id: subj,
          asset_id: assetId,
          kind: "TEXT_EXTRACT",
          pipeline_version: "v1",
          params_sha256: "a".repeat(64),
          status: "COMPLETE",
        })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;

    speakerClusterId = (
      await tx
        .insertInto("speaker_clusters")
        .values({ workspace_id: ws, subject_id: subj, asset_id: assetId, local_label: "SPK_01" })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;

    segmentId = (
      await tx
        .insertInto("segments")
        .values({
          workspace_id: ws,
          subject_id: subj,
          derivative_id: derivativeId,
          asset_id: assetId,
          kind: "PARAGRAPH",
          seq: 1,
          native_text: "Approved story passage",
          audience_id: audience,
          review_state: "APPROVED",
        })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;

    entityId = (
      await tx
        .insertInto("person_entities")
        .values({ workspace_id: ws, subject_id: subj, label: "Subject", is_subject_self: true, audience_id: audience })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;

    claimId = (
      await tx
        .insertInto("claims")
        .values({
          workspace_id: ws,
          subject_id: subj,
          subject_entity_id: entityId,
          predicate: "lived_in",
          object_json: { value: "Hanoi" },
          assertion_kind: "SUBJECT_DIRECT",
          statement: "Lived in Hanoi",
          audience_id: audience,
          review_state: "APPROVED",
        })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;

    await tx
      .insertInto("claim_evidence")
      .values({ workspace_id: ws, claim_id: claimId, segment_id: segmentId, role: "supports", quote: "Hanoi" })
      .execute();

    eventId = (
      await tx
        .insertInto("events")
        .values({
          workspace_id: ws,
          subject_id: subj,
          event_type: "RESIDENCE",
          title: "Moved to Hanoi",
          audience_id: audience,
          review_state: "APPROVED",
        })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;

    await tx
      .insertInto("event_claims")
      .values({ workspace_id: ws, event_id: eventId, claim_id: claimId })
      .execute();

    approvedPersonaId = (
      await tx
        .insertInto("persona_versions")
        .values({
          workspace_id: ws,
          subject_id: subj,
          locale: "en",
          style_json: {},
          evidence_manifest: [],
          consent_version: 1,
          model_version: "idiolect-v1",
          state: "APPROVED",
        })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;

    draftPersonaId = (
      await tx
        .insertInto("persona_versions")
        .values({
          workspace_id: ws,
          subject_id: subj,
          locale: "en",
          style_json: {},
          evidence_manifest: [],
          consent_version: 1,
          model_version: "idiolect-v1",
          state: "DRAFT",
        })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;

    publishedSnapId = (
      await tx
        .insertInto("snapshots")
        .values({
          workspace_id: ws,
          subject_id: subj,
          version: 1,
          policy_version: "pilot-2026-12",
          persona_version_id: approvedPersonaId,
          status: "PUBLISHED",
        })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;

    draftSnapId = (
      await tx
        .insertInto("snapshots")
        .values({
          workspace_id: ws,
          subject_id: subj,
          version: 2,
          policy_version: "pilot-2026-12",
          status: "DRAFT",
        })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;

    await tx
      .insertInto("snapshot_members")
      .values({
        workspace_id: ws,
        snapshot_id: publishedSnapId,
        object_type: "CLAIM",
        object_id: claimId,
        object_version: 1,
      })
      .execute();

    jobId = (
      await tx
        .insertInto("workflow_jobs")
        .values({
          workspace_id: ws,
          subject_id: subj,
          type: "extract_claims",
          idempotency_key: `rls46-${run}:extract`,
          state: "PENDING",
        })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;

    reviewItemId = (
      await tx
        .insertInto("review_items")
        .values({
          workspace_id: ws,
          subject_id: subj,
          target_type: "ASSET",
          target_id: assetId,
          reason: "verify",
        })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;

    biometricRefId = (
      await tx
        .insertInto("biometric_refs")
        .values({
          workspace_id: ws,
          subject_id: subj,
          modality: "VOICE",
          restricted_blob_id: blobId,
          consent_version: 1,
          state: "ACTIVE",
        })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;

    captureSessionId = (
      await tx
        .insertInto("capture_sessions")
        .values({
          workspace_id: ws,
          subject_id: subj,
          prompt_pack: "childhood",
          created_by: owner,
        })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;

    captureResponseId = (
      await tx
        .insertInto("capture_responses")
        .values({
          workspace_id: ws,
          subject_id: subj,
          capture_session_id: captureSessionId,
          prompt_id: "p1",
          prompt_text: "Where did you grow up?",
          response_text: "Hanoi",
        })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;
  });
}, 120_000);

afterAll(async () => {
  if (ws) {
    await withOwner(async (tx) => {
      await sql`update subjects set active_snapshot_id = null where workspace_id = ${ws}`.execute(tx);
      await sql`delete from capture_responses where workspace_id = ${ws}`.execute(tx);
      await sql`delete from capture_sessions where workspace_id = ${ws}`.execute(tx);
      await sql`delete from biometric_refs where workspace_id = ${ws}`.execute(tx);
      await sql`delete from review_items where workspace_id = ${ws}`.execute(tx);
      await sql`delete from workflow_jobs where workspace_id = ${ws}`.execute(tx);
      await sql`delete from snapshot_members where workspace_id = ${ws}`.execute(tx);
      await sql`delete from snapshots where workspace_id = ${ws}`.execute(tx);
      await sql`delete from persona_versions where workspace_id = ${ws}`.execute(tx);
      await sql`delete from event_claims where workspace_id = ${ws}`.execute(tx);
      await sql`delete from events where workspace_id = ${ws}`.execute(tx);
      await sql`delete from claim_evidence where workspace_id = ${ws}`.execute(tx);
      await sql`delete from claims where workspace_id = ${ws}`.execute(tx);
      await sql`delete from segments where workspace_id = ${ws}`.execute(tx);
      await sql`delete from speaker_clusters where workspace_id = ${ws}`.execute(tx);
      await sql`delete from person_entities where workspace_id = ${ws}`.execute(tx);
      await sql`delete from derivatives where workspace_id = ${ws}`.execute(tx);
      await sql`delete from uploads where workspace_id = ${ws}`.execute(tx);
      await sql`delete from asset_versions where workspace_id = ${ws}`.execute(tx);
      await sql`delete from assets where workspace_id = ${ws}`.execute(tx);
      await sql`delete from blobs where workspace_id = ${ws}`.execute(tx);
      await sql`delete from audience_members where workspace_id = ${ws}`.execute(tx);
      await sql`delete from audiences where workspace_id = ${ws}`.execute(tx);
      await sql`delete from memberships where workspace_id = ${ws}`.execute(tx);
      await sql`delete from subjects where workspace_id = ${ws}`.execute(tx);
      await sql`delete from workspaces where id = ${ws}`.execute(tx);
    });
  }
  await closeDb();
});

describe("Migration 0046: 14-table least-privilege RLS", () => {
  it("allows VIEWER to read only Talk-visible rows (PUBLISHED snapshots, APPROVED persona, visible asset_versions/claim_evidence/event_claims) and hides steward-only tables", async () => {
    await withActor({ accountId: viewer }, async (tx) => {
      // Talk-visible reads succeed and filter out DRAFT rows.
      const snaps = await tx.selectFrom("snapshots").select("id").where("subject_id", "=", subj).execute();
      expect(snaps.map((r) => r.id)).toEqual([publishedSnapId]);

      const personas = await tx.selectFrom("persona_versions").select("id").where("subject_id", "=", subj).execute();
      expect(personas.map((r) => r.id)).toEqual([approvedPersonaId]);

      const versions = await tx.selectFrom("asset_versions").select("id").where("asset_id", "=", assetId).execute();
      expect(versions.map((r) => r.id)).toEqual([assetVersionId]);

      const evidence = await tx.selectFrom("claim_evidence").select("claim_id").where("claim_id", "=", claimId).execute();
      expect(evidence).toHaveLength(1);

      const evClaims = await tx.selectFrom("event_claims").select("event_id").where("event_id", "=", eventId).execute();
      expect(evClaims).toHaveLength(1);

      // Steward/internal tables return 0 rows to VIEWER.
      expect(await tx.selectFrom("biometric_refs").select("id").where("workspace_id", "=", ws).execute()).toEqual([]);
      // Blobs: only the AVAILABLE original of the APPROVED, audience-visible asset (needed for ORIGINAL_PLAYBACK).
      expect((await tx.selectFrom("blobs").select("id").where("workspace_id", "=", ws).execute()).map((r) => r.id)).toEqual([blobId]);
      expect(await tx.selectFrom("uploads").select("id").where("workspace_id", "=", ws).execute()).toEqual([]);
      expect(await tx.selectFrom("snapshot_members").select("snapshot_id").where("workspace_id", "=", ws).execute()).toEqual([]);
      expect(await tx.selectFrom("workflow_jobs").select("id").where("workspace_id", "=", ws).execute()).toEqual([]);
      expect(await tx.selectFrom("review_items").select("id").where("workspace_id", "=", ws).execute()).toEqual([]);
      expect(await tx.selectFrom("speaker_clusters").select("id").where("workspace_id", "=", ws).execute()).toEqual([]);
      expect(await tx.selectFrom("capture_sessions").select("id").where("workspace_id", "=", ws).execute()).toEqual([]);
      expect(await tx.selectFrom("capture_responses").select("id").where("workspace_id", "=", ws).execute()).toEqual([]);
    });
  });

  it("blocks VIEWER INSERT on all 14 hardened tables via RLS", async () => {
    const insertChecks: Array<[string, (tx: Parameters<Parameters<typeof withActor>[1]>[0]) => Promise<unknown>]> = [
      [
        "biometric_refs",
        (tx) =>
          tx.insertInto("biometric_refs").values({ workspace_id: ws, subject_id: subj, modality: "VOICE", consent_version: 1 }).execute(),
      ],
      [
        "blobs",
        (tx) =>
          tx.insertInto("blobs").values({ workspace_id: ws, bucket: "b", object_key: `ws/${ws}/viewer-blob-${run}` }).execute(),
      ],
      [
        "uploads",
        (tx) =>
          tx
            .insertInto("uploads")
            .values({
              workspace_id: ws,
              subject_id: subj,
              asset_id: assetId,
              blob_id: blobId,
              part_size_bytes: 512,
              expected_bytes: 512,
              declared_mime: "text/plain",
              created_by: viewer,
              expires_at: new Date(Date.now() + 3_600_000),
            })
            .execute(),
      ],
      [
        "asset_versions",
        (tx) => tx.insertInto("asset_versions").values({ workspace_id: ws, asset_id: assetId, version: 99 }).execute(),
      ],
      [
        "snapshots",
        (tx) =>
          tx.insertInto("snapshots").values({ workspace_id: ws, subject_id: subj, version: 99, policy_version: "p1" }).execute(),
      ],
      [
        "snapshot_members",
        (tx) =>
          tx
            .insertInto("snapshot_members")
            .values({ workspace_id: ws, snapshot_id: publishedSnapId, object_type: "SEGMENT", object_id: segmentId, object_version: 1 })
            .execute(),
      ],
      [
        "persona_versions",
        (tx) =>
          tx
            .insertInto("persona_versions")
            .values({
              workspace_id: ws,
              subject_id: subj,
              locale: "en",
              style_json: {},
              evidence_manifest: [],
              consent_version: 1,
              model_version: "v1",
            })
            .execute(),
      ],
      [
        "workflow_jobs",
        (tx) =>
          tx
            .insertInto("workflow_jobs")
            .values({ workspace_id: ws, subject_id: subj, type: "extract_claims", idempotency_key: `viewer-${run}`, state: "PENDING" })
            .execute(),
      ],
      [
        "review_items",
        (tx) =>
          tx
            .insertInto("review_items")
            .values({ workspace_id: ws, subject_id: subj, target_type: "CLAIM", target_id: claimId, reason: "viewer" })
            .execute(),
      ],
      [
        "speaker_clusters",
        (tx) =>
          tx.insertInto("speaker_clusters").values({ workspace_id: ws, subject_id: subj, asset_id: assetId, local_label: "SPK_99" }).execute(),
      ],
      [
        "claim_evidence",
        (tx) =>
          tx.insertInto("claim_evidence").values({ workspace_id: ws, claim_id: claimId, segment_id: segmentId, role: "context_only" }).execute(),
      ],
      [
        "event_claims",
        (tx) => tx.insertInto("event_claims").values({ workspace_id: ws, event_id: eventId, claim_id: claimId }).execute(),
      ],
      [
        "capture_sessions",
        (tx) =>
          tx.insertInto("capture_sessions").values({ workspace_id: ws, subject_id: subj, prompt_pack: "p", created_by: viewer }).execute(),
      ],
      [
        "capture_responses",
        (tx) =>
          tx
            .insertInto("capture_responses")
            .values({
              workspace_id: ws,
              subject_id: subj,
              capture_session_id: captureSessionId,
              prompt_id: "p2",
              prompt_text: "x",
            })
            .execute(),
      ],
    ];

    for (const [table, fn] of insertChecks) {
      await expect(withActor({ accountId: viewer }, fn), `VIEWER INSERT must fail on ${table}`).rejects.toThrow(
        /row-level security/i,
      );
    }
  });

  it("blocks VIEWER UPDATE (0 rows affected) and revokes DELETE for posthumous_app on all 14 hardened tables", async () => {
    await withActor({ accountId: viewer }, async (tx) => {
      expect(Number((await tx.updateTable("biometric_refs").set({ state: "REVOKED" }).where("id", "=", biometricRefId).executeTakeFirst()).numUpdatedRows)).toBe(0);
      expect(Number((await tx.updateTable("blobs").set({ state: "RESTRICTED" }).where("id", "=", blobId).executeTakeFirst()).numUpdatedRows)).toBe(0);
      expect(Number((await tx.updateTable("uploads").set({ state: "ABORTED" }).where("id", "=", uploadId).executeTakeFirst()).numUpdatedRows)).toBe(0);
      expect(Number((await tx.updateTable("asset_versions").set({ processing_status: "HACKED" }).where("id", "=", assetVersionId).executeTakeFirst()).numUpdatedRows)).toBe(0);
      expect(Number((await tx.updateTable("snapshots").set({ status: "REVOKED" }).where("id", "=", publishedSnapId).executeTakeFirst()).numUpdatedRows)).toBe(0);
      expect(Number((await tx.updateTable("snapshot_members").set({ object_version: 9 }).where("snapshot_id", "=", publishedSnapId).executeTakeFirst()).numUpdatedRows)).toBe(0);
      expect(Number((await tx.updateTable("persona_versions").set({ state: "REVOKED" }).where("id", "=", approvedPersonaId).executeTakeFirst()).numUpdatedRows)).toBe(0);
      expect(Number((await tx.updateTable("workflow_jobs").set({ state: "CANCELLED" }).where("id", "=", jobId).executeTakeFirst()).numUpdatedRows)).toBe(0);
      expect(Number((await tx.updateTable("review_items").set({ state: "CANCELLED" }).where("id", "=", reviewItemId).executeTakeFirst()).numUpdatedRows)).toBe(0);
      expect(Number((await tx.updateTable("speaker_clusters").set({ review_state: "REJECTED" }).where("id", "=", speakerClusterId).executeTakeFirst()).numUpdatedRows)).toBe(0);
      expect(Number((await tx.updateTable("claim_evidence").set({ quote: "tampered" }).where("claim_id", "=", claimId).executeTakeFirst()).numUpdatedRows)).toBe(0);
      expect(Number((await tx.updateTable("event_claims").set({ workspace_id: ws }).where("event_id", "=", eventId).executeTakeFirst()).numUpdatedRows)).toBe(0);
      expect(Number((await tx.updateTable("capture_sessions").set({ state: "ABANDONED" }).where("id", "=", captureSessionId).executeTakeFirst()).numUpdatedRows)).toBe(0);
      expect(Number((await tx.updateTable("capture_responses").set({ skipped: true }).where("id", "=", captureResponseId).executeTakeFirst()).numUpdatedRows)).toBe(0);
    });

    const tables = [
      "biometric_refs",
      "blobs",
      "uploads",
      "asset_versions",
      "snapshots",
      "snapshot_members",
      "persona_versions",
      "workflow_jobs",
      "review_items",
      "speaker_clusters",
      "claim_evidence",
      "event_claims",
      "capture_sessions",
      "capture_responses",
    ] as const;

    for (const table of tables) {
      await expect(
        withActor({ accountId: viewer }, (tx) => tx.deleteFrom(table).where("workspace_id", "=", ws).execute()),
        `VIEWER DELETE must be permission denied on ${table}`,
      ).rejects.toThrow(/permission denied/i);

      await expect(
        withActor({ accountId: owner }, (tx) => tx.deleteFrom(table).where("workspace_id", "=", ws).execute()),
        `OWNER DELETE must also be permission denied under posthumous_app on ${table}`,
      ).rejects.toThrow(/permission denied/i);
    }
  });

  it("keeps worker_scope working on the 14 tables and restricts direct app.bump_policy_epoch to governing roles", async () => {
    await withJob({ workspaceId: ws, subjectId: subj }, async (tx) => {
      expect((await tx.selectFrom("snapshots").select("id").where("subject_id", "=", subj).execute()).length).toBe(2);
      expect((await tx.selectFrom("workflow_jobs").select("id").where("id", "=", jobId).execute()).length).toBe(1);
    });

    // VIEWER, CONTRIBUTOR, and signed-out callers cannot directly bump policy_epoch.
    await expect(
      withActor({ accountId: viewer }, (tx) => sql`select app.bump_policy_epoch(${subj}::uuid, 'viewer_attempt')`.execute(tx)),
    ).rejects.toThrow(/not permitted/i);

    await expect(
      withActor({ accountId: contributor }, (tx) => sql`select app.bump_policy_epoch(${subj}::uuid, 'contrib_attempt')`.execute(tx)),
    ).rejects.toThrow(/not permitted/i);

    await expect(
      withAnonymous((tx) => sql`select app.bump_policy_epoch(${subj}::uuid, 'anon_attempt')`.execute(tx)),
    ).rejects.toThrow(/not permitted/i);

    // OWNER (governing role) and scoped worker succeed.
    const ownerRes = await withActor({ accountId: owner }, (tx) =>
      sql<{ e: number }>`select app.bump_policy_epoch(${subj}::uuid, 'owner_test') as e`.execute(tx),
    );
    expect(Number(ownerRes.rows[0]?.e)).toBeGreaterThan(0);

    const workerRes = await withJob({ workspaceId: ws, subjectId: subj }, (tx) =>
      sql<{ e: number }>`select app.bump_policy_epoch(${subj}::uuid, 'worker_test') as e`.execute(tx),
    );
    expect(Number(workerRes.rows[0]?.e)).toBeGreaterThan(Number(ownerRes.rows[0]?.e));
  });
});

describe("Migration 0049: CONTRIBUTOR reads only the blobs they uploaded (review R7)", () => {
  let contributorBlob: string;
  let ownerBlob: string;

  beforeAll(async () => {
    await withOwner(async (tx) => {
      const rows = await tx
        .insertInto("blobs")
        .values([
          { workspace_id: ws, bucket: "test-bucket", object_key: `ws/${ws}/r7-contrib-${run}`, state: "AVAILABLE", uploader_account_id: contributor },
          { workspace_id: ws, bucket: "test-bucket", object_key: `ws/${ws}/r7-owner-${run}`, state: "AVAILABLE", uploader_account_id: owner },
        ])
        .returning("id")
        .execute();
      contributorBlob = rows[0]!.id;
      ownerBlob = rows[1]!.id;
    });
  });

  it("a CONTRIBUTOR sees their own blob and not another uploader's or an unattributed blob", async () => {
    const seen = await withActor({ accountId: contributor }, (tx) =>
      tx.selectFrom("blobs").select("id").where("workspace_id", "=", ws).execute(),
    );
    const ids = seen.map((r) => r.id);
    expect(ids).toContain(contributorBlob);
    expect(ids).not.toContain(ownerBlob);
    expect(ids).not.toContain(blobId);
  });

  it("stewards still read every blob in the workspace", async () => {
    const seen = await withActor({ accountId: owner }, (tx) =>
      tx.selectFrom("blobs").select("id").where("workspace_id", "=", ws).execute(),
    );
    const ids = seen.map((r) => r.id);
    expect(ids).toEqual(expect.arrayContaining([contributorBlob, ownerBlob, blobId]));
  });

  it("a CONTRIBUTOR can insert and read back a blob attributed to themselves (story write path)", async () => {
    const id = await withActor({ accountId: contributor }, async (tx) =>
      (
        await tx
          .insertInto("blobs")
          .values({ workspace_id: ws, bucket: "test-bucket", object_key: `ws/${ws}/r7-self-${run}`, state: "AVAILABLE", uploader_account_id: contributor })
          .returning("id")
          .executeTakeFirstOrThrow()
      ).id,
    );
    expect(id).toBeTruthy();
  });

  it("a CONTRIBUTOR cannot insert a blob attributed to someone else, because RETURNING fails the SELECT policy", async () => {
    await expect(
      withActor({ accountId: contributor }, (tx) =>
        tx
          .insertInto("blobs")
          .values({ workspace_id: ws, bucket: "test-bucket", object_key: `ws/${ws}/r7-spoof-${run}`, state: "AVAILABLE", uploader_account_id: owner })
          .returning("id")
          .executeTakeFirstOrThrow(),
      ),
    ).rejects.toThrow(/row-level security/i);
  });
});

describe("Migration 0067: blob rows stay inside a steward's memorial, and asset columns are granted one by one", () => {
  let executorB: string;
  let subjectB: string;
  let originalB: string;
  let derivedB: string;
  let loose: string;

  beforeAll(async () => {
    executorB = await resolveAccount(ident("rls67-executor-b"));
    await withOwner(async (tx) => {
      subjectB = (
        await tx
          .insertInto("subjects")
          .values({ workspace_id: ws, display_name: `RLS67 ${run}`, is_fixture: true, owner_account_id: owner })
          .returning("id")
          .executeTakeFirstOrThrow()
      ).id;
      await tx
        .insertInto("memberships")
        .values({ workspace_id: ws, account_id: executorB, subject_id: subjectB, role: "EXECUTOR", granted_by: owner })
        .execute();
      const blobs = await tx
        .insertInto("blobs")
        .values(
          ["original", "derived", "loose"].map((name) => ({
            workspace_id: ws,
            bucket: "test-bucket",
            object_key: `ws/${ws}/rls67-${name}-${run}`,
            state: "QUARANTINED",
          })),
        )
        .returning("id")
        .execute();
      originalB = blobs[0]!.id;
      derivedB = blobs[1]!.id;
      loose = blobs[2]!.id;
      const asset = await tx
        .insertInto("assets")
        .values({
          workspace_id: ws,
          subject_id: subjectB,
          uploader_id: owner,
          kind: "AUDIO",
          original_blob_id: originalB,
          rights_assertion: "owner",
          state: "PROCESSING",
          source_origin: "FIXTURE",
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      await tx
        .insertInto("derivatives")
        .values({
          workspace_id: ws,
          subject_id: subjectB,
          asset_id: asset.id,
          blob_id: derivedB,
          kind: "PROXY",
          pipeline_version: "rls67",
          params_sha256: "rls67",
        })
        .execute();
    });
  });

  const visibleTo = async (accountId: string) =>
    (await withActor({ accountId }, (tx) => tx.selectFrom("blobs").select("id").where("workspace_id", "=", ws).execute())).map((row) => row.id);

  it("shows a memorial-scoped steward the blobs of that memorial only", async () => {
    const ids = await visibleTo(executorB);
    expect(ids.sort()).toEqual([originalB, derivedB].sort());
    expect(ids).not.toContain(blobId);
    expect(ids).not.toContain(loose);
  });

  it("still shows a workspace-wide owner every blob", async () => {
    expect(await visibleTo(owner)).toEqual(expect.arrayContaining([blobId, originalB, derivedB, loose]));
  });

  it("lets a memorial-scoped steward write and read back a blob before any asset points at it", async () => {
    const own = await withActor({ accountId: executorB }, async (tx) =>
      (
        await tx
          .insertInto("blobs")
          .values({ workspace_id: ws, bucket: "test-bucket", object_key: `ws/${ws}/rls67-own-${run}`, state: "AVAILABLE", uploader_account_id: executorB })
          .returning("id")
          .executeTakeFirstOrThrow()
      ).id,
    );
    expect(await visibleTo(executorB)).toContain(own);
  });

  it("does not let a memorial-scoped steward change another memorial's blob row", async () => {
    const changed = await withActor({ accountId: executorB }, (tx) =>
      tx.updateTable("blobs").set({ state: "RESTRICTED" }).where("id", "=", blobId).executeTakeFirst(),
    );
    expect(Number(changed.numUpdatedRows)).toBe(0);
  });

  it("lets the app role change only an asset's state, failure code and content hash", async () => {
    await withActor({ accountId: owner }, (tx) =>
      tx.updateTable("assets").set({ state: "APPROVED", failure_code: null, content_sha256: "0".repeat(64) }).where("id", "=", assetId).execute(),
    );
    for (const patch of [{ subject_id: subjectB }, { audience_id: null }, { original_blob_id: originalB }, { uploader_id: executorB }, { rights_state: "VERIFIED" }]) {
      await expect(
        withActor({ accountId: owner }, (tx) => tx.updateTable("assets").set(patch).where("id", "=", assetId).execute()),
      ).rejects.toThrow(/permission denied/i);
    }
  });
});
