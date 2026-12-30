import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const testUrl = process.env.NEON_POSTGRES_URL_TEST;
if (!testUrl) throw new Error("NEON_POSTGRES_URL_TEST is required for integration tests");
if (testUrl === process.env.NEON_POSTGRES_URL) {
  throw new Error("integration tests must not target the primary branch");
}
process.env.NEON_POSTGRES_URL = testUrl;
delete process.env.NEON_POSTGRES_URL_DIRECT;

const { closeDb, resolveAccount, sql, withActor, withJob } = await import("@posthumous/db");
const { migrate } = await import("@posthumous/db/migrate");
const { start } = await import("workflow/api");
const { ingestAsset } = await import("./ingest-asset");
const { deleteObjectWithReceipt, originalObjectKey, putObjectBytes, quarantineObjectKey, uuidv7 } = await import(
  "@posthumous/storage"
);
const { drainOutbox, sweepLeases } = await import("../src/app/api/internal/maintenance");

const run = randomUUID().slice(0, 8);
const sha = "ab".repeat(32);

// CI holds only Neon test + Upstash secrets, so the step that needs a real object is skipped there. The same
// logic runs in CI against a mock store in packages/services/test/integration/upload-intake.test.ts.
const hasStorage = Boolean(process.env.AWS_ENDPOINT_URL_S3);

let owner = "";
let workspaceId = "";
let subjectId = "";

beforeAll(async () => {
  await migrate({ log: () => {} });
  owner = await resolveAccount({
    issuer: "fixture",
    sub: `${run}-owner`,
    email: `owner-${run}@example.test`,
    name: "Fixture Owner",
  });
  workspaceId = await withActor({ accountId: owner }, async (tx) => {
    const created = await sql<{ id: string }>`select app.create_workspace(${`WS ${run}`}) as id`.execute(tx);
    return created.rows[0]!.id;
  });
  subjectId = await withActor({ accountId: owner }, async (tx) => {
    const row = await tx
      .insertInto("subjects")
      .values({
        workspace_id: workspaceId,
        display_name: "Fixture Subject",
        is_fixture: true,
        owner_account_id: owner,
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    return row.id;
  });
}, 180_000);

afterAll(async () => {
  await closeDb();
});

async function seedUpload(state: "COMPLETED" | "OPEN", withHash: boolean) {
  const uploadId = uuidv7();
  const blobId = uuidv7();
  const objectKey = quarantineObjectKey(workspaceId, uploadId, blobId);
  return withActor({ accountId: owner }, async (tx) => {
    const blob = await tx
      .insertInto("blobs")
      .values({
        id: blobId,
        workspace_id: workspaceId,
        bucket: process.env.STORAGE_BUCKET ?? "posthumousfiles",
        object_key: objectKey,
        sha256: withHash ? sha : null,
        state: "PENDING",
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    const asset = await tx
      .insertInto("assets")
      .values({
        workspace_id: workspaceId,
        subject_id: subjectId,
        uploader_id: owner,
        kind: "TEXT",
        rights_assertion: "fixture",
        source_origin: "FIXTURE",
        state: "UPLOADING",
        original_blob_id: blob.id,
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    const upload = await tx
      .insertInto("uploads")
      .values({
        id: uploadId,
        workspace_id: workspaceId,
        subject_id: subjectId,
        asset_id: asset.id,
        blob_id: blob.id,
        part_size_bytes: 1024,
        expected_bytes: 1024,
        declared_mime: "text/plain",
        state,
        created_by: owner,
        expires_at: new Date(Date.now() + 60_000),
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    return { assetId: asset.id, uploadId: upload.id, blobId: blob.id, objectKey };
  });
}

describe("ingestAsset", () => {
  it.skipIf(!hasStorage)("moves a checked upload to review without a scanner, and a second run opens no second review", async () => {
    const seeded = await seedUpload("COMPLETED", true);
    const originalKey = originalObjectKey(workspaceId, seeded.blobId);
    await putObjectBytes({ key: seeded.objectKey, bytes: Buffer.from("Fixture story text.\n"), contentType: "text/plain" });
    try {
      const input = { workspaceId, subjectId, assetId: seeded.assetId, uploadId: seeded.uploadId };
      const first = await start(ingestAsset, [input]);
      expect(await first.returnValue).toEqual({ status: "AWAITING_REVIEW" });
      const second = await start(ingestAsset, [input]);
      expect(await second.returnValue).toEqual({ status: "AWAITING_REVIEW" });

      await withJob({ workspaceId, subjectId }, async (tx) => {
        const asset = await tx.selectFrom("assets").select(["state", "failure_code"]).where("id", "=", seeded.assetId).executeTakeFirstOrThrow();
        expect(asset).toEqual({ state: "REVIEW_REQUIRED", failure_code: null });
        const blob = await tx.selectFrom("blobs").select(["state", "object_key"]).where("id", "=", seeded.blobId).executeTakeFirstOrThrow();
        expect(blob).toEqual({ state: "AVAILABLE", object_key: originalKey });
        const reviews = await tx
          .selectFrom("review_items")
          .select(["reason", "state"])
          .where("target_type", "=", "ASSET")
          .where("target_id", "=", seeded.assetId)
          .execute();
        expect(reviews).toEqual([{ reason: "new_upload", state: "OPEN" }]);
        const job = await tx
          .selectFrom("workflow_jobs")
          .select(["state", "error_code"])
          .where("idempotency_key", "=", `ingest-asset:${seeded.assetId}`)
          .executeTakeFirstOrThrow();
        expect(job).toEqual({ state: "SUCCEEDED", error_code: null });
      });
    } finally {
      for (const key of [seeded.objectKey, originalKey]) await deleteObjectWithReceipt({ key }).catch(() => undefined);
    }
  });

  it("holds a completed upload that has no checksum", async () => {
    const seeded = await seedUpload("COMPLETED", false);
    const runResult = await start(ingestAsset, [
      { workspaceId, subjectId, assetId: seeded.assetId, uploadId: seeded.uploadId },
    ]);
    expect(await runResult.returnValue).toEqual({ status: "HELD", reason: "checksum_missing" });
  });

  it("leaves an upload that is still open alone", async () => {
    const seeded = await seedUpload("OPEN", false);
    const runResult = await start(ingestAsset, [
      { workspaceId, subjectId, assetId: seeded.assetId, uploadId: seeded.uploadId },
    ]);
    expect(await runResult.returnValue).toEqual({ status: "HELD", reason: "upload_incomplete" });
    await withJob({ workspaceId, subjectId }, async (tx) => {
      const asset = await tx.selectFrom("assets").select("state").where("id", "=", seeded.assetId).executeTakeFirstOrThrow();
      expect(asset.state).toBe("UPLOADING");
      const reviews = await tx.selectFrom("review_items").select("id").where("target_id", "=", seeded.assetId).execute();
      expect(reviews).toHaveLength(0);
    });
  });
});

describe("maintenance", () => {
  it("publishes an outbox row without returning its payload", async () => {
    const aggregateId = randomUUID();
    await withActor({ accountId: owner }, (tx) =>
      tx
        .insertInto("outbox")
        .values({
          workspace_id: workspaceId,
          aggregate_type: "subject",
          aggregate_id: aggregateId,
          event_type: "fixture.epoch",
          payload: { epoch: 1 },
          // Stamp before any shared test-branch backlog so app.drain_outbox picks this row on its first batch.
          created_at: new Date("2020-01-01T00:00:00.000Z"),
        })
        .execute(),
    );
    let published = false;
    for (let attempt = 0; attempt < 40 && !published; attempt += 1) {
      await drainOutbox();
      const probe = await withJob({ workspaceId }, (tx) =>
        tx.selectFrom("outbox").select("published_at").where("aggregate_id", "=", aggregateId).executeTakeFirst(),
      );
      published = Boolean(probe?.published_at);
    }
    const row = await withJob({ workspaceId }, async (tx) =>
      tx
        .selectFrom("outbox")
        .select(["published_at", "attempts", "last_error", "payload"])
        .where("aggregate_id", "=", aggregateId)
        .executeTakeFirstOrThrow(),
    );
    expect(row.published_at).toBeTruthy();
    expect(row.attempts).toBeGreaterThan(0);
    expect(row.last_error).toBeNull();
    expect(row.payload).toEqual({ epoch: 1 });
  });

  it("expires a stale session and flags an old processing turn", async () => {
    const sessionId = await withActor({ accountId: owner }, async (tx) => {
      const session = await tx
        .insertInto("sessions")
        .values({
          workspace_id: workspaceId,
          subject_id: subjectId,
          viewer_id: owner,
          policy_epoch: 1,
          requested_mode: "ARCHIVE",
          effective_mode: "ARCHIVE",
          state: "ACTIVE",
          expires_at: new Date(Date.now() - 60_000),
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      await tx
        .insertInto("turns")
        .values({
          workspace_id: workspaceId,
          session_id: session.id,
          seq: 1,
          request_id: `req-${run}-${randomUUID()}`,
          generation_id: 0,
          policy_epoch: 1,
          state: "PROCESSING",
          created_at: new Date(Date.now() - 11 * 60_000),
        })
        .execute();
      return session.id;
    });

    await sweepLeases();
    await withActor({ accountId: owner }, async (tx) => {
      const session = await tx.selectFrom("sessions").select(["state", "close_reason"]).where("id", "=", sessionId).executeTakeFirstOrThrow();
      expect(session).toEqual({ state: "EXPIRED", close_reason: "expired" });
      const turn = await tx.selectFrom("turns").select("cancel_requested").where("session_id", "=", sessionId).executeTakeFirstOrThrow();
      expect(turn.cancel_requested).toBe(true);
    });

    await sweepLeases();
    await withActor({ accountId: owner }, async (tx) => {
      const session = await tx.selectFrom("sessions").select("state").where("id", "=", sessionId).executeTakeFirstOrThrow();
      expect(session.state).toBe("EXPIRED");
    });
  });
});
