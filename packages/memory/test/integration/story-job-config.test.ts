import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { namedRouterDouble } from "../helpers/named-router-double";

const testUrl = process.env.NEON_POSTGRES_URL_TEST;
const enabled = Boolean(testUrl) && testUrl !== process.env.NEON_POSTGRES_URL;
if (enabled && testUrl) {
  process.env.NEON_POSTGRES_URL = testUrl;
  delete process.env.NEON_POSTGRES_URL_DIRECT;
}

/** A story queued before a prompt change keeps a job key built from the old extraction config. */
describe.skipIf(!enabled)("extraction job survives an extraction config change", () => {
  let db: typeof import("@posthumous/db");
  let memory: typeof import("../../src/index");
  let owner = "";
  let workspaceId = "";

  beforeAll(async () => {
    db = await import("@posthumous/db");
    memory = await import("../../src/index");
    const run = randomUUID().slice(0, 8);
    owner = await db.resolveAccount({
      issuer: "fixture",
      sub: `jobcfg-${run}-owner`,
      email: `jobcfg-${run}@example.test`,
      name: "Job config owner",
    });
    workspaceId = await db.withActor({ accountId: owner }, async (tx) =>
      (await db.sql<{ id: string }>`select app.create_workspace(${`Job config ${run}`}) as id`.execute(tx)).rows[0]!.id);
  }, 180_000);

  afterAll(async () => {
    await db?.closeDb();
  });

  async function storyQueuedUnderOldConfig(text: string) {
    return db.withActor({ accountId: owner }, async (tx) => {
      const subjectId = (await tx.insertInto("subjects").values({
        workspace_id: workspaceId,
        display_name: `Job ${randomUUID().slice(0, 8)}`,
        is_fixture: true,
        owner_account_id: owner,
      }).returning("id").executeTakeFirstOrThrow()).id;
      const scope = { workspace_id: workspaceId, subject_id: subjectId };
      const sha = createHash("sha256").update(text, "utf8").digest("hex");
      const blobId = (await tx.insertInto("blobs").values({
        workspace_id: workspaceId, bucket: "fixture", object_key: `fixture/${randomUUID()}`, version_id: null,
        sha256: sha, size_bytes: Buffer.byteLength(text), mime: "text/plain",
      }).returning("id").executeTakeFirstOrThrow()).id;
      const assetId = (await tx.insertInto("assets").values({
        ...scope, uploader_id: owner, kind: "TEXT", rights_assertion: "fixture", state: "PROCESSING",
        source_origin: "FIXTURE", original_blob_id: blobId, content_sha256: sha,
      }).returning("id").executeTakeFirstOrThrow()).id;
      const versionId = (await tx.insertInto("asset_versions").values({
        workspace_id: workspaceId, asset_id: assetId, version: 1,
        metadata_json: { authorship: "SUBJECT", language: "en", origin: "TYPED" },
      }).returning("id").executeTakeFirstOrThrow()).id;
      const derivativeId = (await tx.insertInto("derivatives").values({
        ...scope, asset_id: assetId, kind: "TEXT_EXTRACT", pipeline_version: "text-v1", params_sha256: "fixture",
      }).returning("id").executeTakeFirstOrThrow()).id;
      await tx.insertInto("segments").values({
        ...scope, derivative_id: derivativeId, asset_id: assetId, seq: 0, kind: "PARAGRAPH", native_text: text,
        review_state: "PENDING", authored_by_subject: true,
      }).execute();
      const jobId = (await tx.insertInto("workflow_jobs").values({
        ...scope, type: "extract_claims", idempotency_key: `${versionId}:extract_claims:text-v1:older-config`,
        workflow_run_id: null, state: "PENDING", progress: { stage: "extract_claims" }, error_code: null,
        policy_epoch: 1,
      }).returning("id").executeTakeFirstOrThrow()).id;
      return { subjectId, assetId, jobId };
    });
  }

  it("replays the same story and returns its existing job", async () => {
    const text = `The river was wide ${randomUUID()}.`;
    const queued = await storyQueuedUnderOldConfig(text);

    const replay = await memory.addStory(owner, {
      workspaceId,
      subjectId: queued.subjectId,
      text,
      language: "en",
      authorship: "SUBJECT",
      audienceId: null,
      rightsAssertion: "fixture story",
    });

    expect(replay).toMatchObject({ replayed: true, assetId: queued.assetId, jobId: queued.jobId });
  });

  it("still extracts a job that was queued before the change", async () => {
    const queued = await storyQueuedUnderOldConfig(`The hill was steep ${randomUUID()}.`);

    const result = await memory.runClaimExtraction(
      { workspaceId, subjectId: queued.subjectId, jobId: queued.jobId },
      queued.assetId,
      { router: namedRouterDouble({ claims: [] }) },
    );

    expect(result).toMatchObject({ jobId: queued.jobId, replayed: false });
  });
});
