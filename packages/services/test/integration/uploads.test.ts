import { createHash, randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const testUrl = process.env.NEON_POSTGRES_URL_TEST;
const runIntegration = Boolean(testUrl);
const hasStorage = Boolean(process.env.AWS_ENDPOINT_URL_S3);

if (runIntegration && testUrl) {
  if (testUrl === process.env.NEON_POSTGRES_URL_DIRECT) throw new Error("do not use the direct owner URL");
  process.env.NEON_POSTGRES_URL = testUrl;
  delete process.env.NEON_POSTGRES_URL_DIRECT;
}
// CI holds only Neon test + Upstash secrets; locally a missing storage endpoint is a hard failure.
if (runIntegration && !hasStorage && !process.env.CI) throw new Error("AWS_ENDPOINT_URL_S3 required");

const run = randomUUID().slice(0, 8);

describe.skipIf(!runIntegration || !hasStorage)("resumable upload into quarantine on the test branch", () => {
  let services: typeof import("../../src/index");
  let db: typeof import("@posthumous/db");
  let storage: typeof import("@posthumous/storage");
  let owner = "";
  let contributor = "";
  let viewer = "";
  let workspaceId = "";
  let subjectId = "";
  const objectKeys: string[] = [];

  beforeAll(async () => {
    const helpers = await import("./helpers");
    db = await import("@posthumous/db");
    services = await import("../../src/index");
    storage = await import("@posthumous/storage");
    owner = await helpers.fixtureAccount(helpers.fixtureIdent("upload-owner", run));
    contributor = await helpers.fixtureAccount(helpers.fixtureIdent("upload-contributor", run));
    viewer = await helpers.fixtureAccount(helpers.fixtureIdent("upload-viewer", run));
    await helpers.attestAdult(owner);
    await helpers.attestAdult(contributor);
    await helpers.attestAdult(viewer);
    // A memorial of the owner's own life, so the owner can record consent for it.
    helpers.installStepUpMock();
    await helpers.grantStepUp(owner);
    subjectId = (await services.createMemorial(
      { accountId: owner },
      { displayName: `Upload Keeper ${run}`, locale: "en", kind: "self", deathConfirmed: false, adultConfirmed: true },
    )).subjectId;
    workspaceId = (await db.withOwner((tx) => tx.selectFrom("subjects").select("workspace_id").where("id", "=", subjectId).executeTakeFirstOrThrow())).workspace_id;
    await db.withActor({ accountId: owner }, (tx) =>
      tx
        .insertInto("memberships")
        .values([
          { workspace_id: workspaceId, account_id: contributor, subject_id: subjectId, role: "CONTRIBUTOR", granted_by: owner, status: "ACTIVE" },
          { workspace_id: workspaceId, account_id: viewer, subject_id: subjectId, role: "VIEWER", granted_by: owner, status: "ACTIVE" },
        ])
        .execute(),
    );
    // Contributing needs an active archive consent, as for stories.
    await expect(services.createUpload({ accountId: contributor }, subjectId, {
      kind: "AUDIO", filename: "early.wav", declaredMime: "audio/wav", expectedBytes: 10,
      rightsAssertion: "Mine.", declaredPurpose: "archive",
    })).rejects.toMatchObject({ message: "consent_required" });
    for (const decision of ["PENDING", "VERIFIED", "ACTIVE"] as const) {
      await services.recordConsentEvent({ accountId: owner }, { subjectId, purpose: "archive", version: 1, decision, policyVersion: "pilot-2026-12" });
    }
  }, 180_000);

  afterAll(async () => {
    for (const key of objectKeys) await storage?.deleteObjectWithReceipt({ key }).catch(() => undefined);
    if (db && workspaceId) {
      await db
        .withOwner(async (tx) => {
          for (const table of ["uploads", "assets", "blobs", "consent_state", "consent_events", "memberships", "subjects"] as const) {
            await tx.deleteFrom(table).where("workspace_id", "=", workspaceId).execute();
          }
          await tx.deleteFrom("workspaces").where("id", "=", workspaceId).execute();
        })
        .catch(() => console.info("uploads_cleanup_failed", { workspaceId }));
    }
    await db?.closeDb();
  }, 180_000);

  it("lets a contributor upload, records the server's checksum and leaves the blob PENDING", async () => {
    const actor = { accountId: contributor };
    const bytes = randomBytes(64 * 1024);
    const body = {
      kind: "AUDIO",
      filename: `note-${run}.wav`,
      declaredMime: "audio/wav",
      expectedBytes: bytes.length,
      rightsAssertion: "I recorded this and may share it.",
      declaredPurpose: "archive",
    };
    await expect(services.createUpload({ accountId: viewer }, subjectId, body)).rejects.toMatchObject({ code: "forbidden" });
    const intent = await services.createUpload(actor, subjectId, body);
    const signed = await services.signUploadParts(actor, intent.uploadId, { partNumbers: [1] });
    const put = await fetch(signed.parts[0]!.url, { method: "PUT", body: new Uint8Array(bytes) });
    expect(put.ok).toBe(true);
    const listed = await services.listUploadParts(actor, intent.uploadId);
    expect(listed.parts.map((part) => part.size)).toEqual([bytes.length]);
    const key = await db.withOwner((tx) => tx.selectFrom("blobs").select(["object_key"]).where("id", "=", intent.blobId).executeTakeFirstOrThrow());
    objectKeys.push(key.object_key);

    // Two completions at once: one reads the object, the other is turned away.
    const claim = { parts: listed.parts.map((part) => ({ partNumber: part.partNumber, etag: part.etag })) };
    const attempts = await Promise.allSettled([
      services.completeUpload(actor, intent.uploadId, claim),
      services.completeUpload(actor, intent.uploadId, claim),
    ]);
    const won = attempts.filter((attempt) => attempt.status === "fulfilled");
    expect(won).toHaveLength(1);
    expect(attempts.find((attempt) => attempt.status === "rejected")).toMatchObject({ reason: { message: "upload_completing" } });
    const done = won[0]!.value;
    const sha = createHash("sha256").update(bytes).digest("hex");
    expect(done.asset.contentSha256).toBe(sha);
    const blob = await db.withOwner((tx) =>
      tx.selectFrom("blobs").select(["sha256", "size_bytes", "state"]).where("id", "=", intent.blobId).executeTakeFirstOrThrow(),
    );
    expect(blob).toMatchObject({ sha256: sha, state: "PENDING" });
    expect(Number(blob.size_bytes)).toBe(bytes.length);
    // Nobody else can write a checksum onto that blob through the same function.
    const denied = await db.withActor({ accountId: viewer }, (tx) =>
      db.sql<{ ok: boolean }>`select app.record_upload_digest(${intent.uploadId}::uuid, ${"0".repeat(64)}, 1) as ok`.execute(tx),
    );
    expect(denied.rows[0]?.ok).toBe(false);
    await expect(services.getAssetStatus({ accountId: viewer }, subjectId, done.asset.id)).rejects.toMatchObject({ code: "not_found" });
  }, 180_000);
});
