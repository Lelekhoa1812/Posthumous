import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { UploadStorage } from "../../src/upload-storage";

const testUrl = process.env.NEON_POSTGRES_URL_TEST;
const runIntegration = Boolean(testUrl);

if (runIntegration && testUrl) {
  if (testUrl === process.env.NEON_POSTGRES_URL_DIRECT) throw new Error("do not use the direct owner URL");
  process.env.NEON_POSTGRES_URL = testUrl;
  delete process.env.NEON_POSTGRES_URL_DIRECT;
}

const run = randomUUID().slice(0, 8);
const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const program = Uint8Array.from([0x4d, 0x5a, 0x90, 0x00]);

/** Named mock object store: keys in memory, so this runs where CI has a database and no bucket. */
function mockStorage() {
  const objects = new Map<string, Uint8Array>();
  const sizes = new Map<string, number>();
  const mock: UploadStorage = {
    bucket: () => "mock-bucket",
    createMultipart: async (input) => {
      sizes.set(input.key, input.expectedBytes);
      return { uploadId: `mock-${randomUUID()}` };
    },
    presignPart: async () => ({ url: "https://mock.invalid/part" }),
    listParts: async () => [{ partNumber: 1, etag: "mock-etag", size: 8 }],
    completeFromListed: async () => undefined,
    hashObject: async (input) => ({ sha256Hex: "cd".repeat(32), sizeBytes: sizes.get(input.key) ?? 8 }),
    abort: async () => undefined,
    readHead: async (input) => {
      const found = objects.get(input.key);
      if (!found) throw new Error("mock object missing");
      return found;
    },
    copyToOriginals: async (input) => {
      const source = [...objects.keys()].find((key) => key.includes("quarantine/") && key.endsWith(input.blobId));
      if (!source) throw new Error("mock object missing");
      const destKey = `ws/${input.workspaceId}/originals/${input.blobId}`;
      objects.set(destKey, objects.get(source)!);
      return { destKey };
    },
    discard: async (input) => {
      objects.delete(input.key);
    },
    presignDownload: async (input) => ({ url: `https://mock.invalid/${input.key}?name=${input.filename}`, expiresInSeconds: 300 }),
  };
  return { mock, objects };
}

describe.skipIf(!runIntegration)("upload intake and review on the test branch", () => {
  let services: typeof import("../../src/index");
  let db: typeof import("@posthumous/db");
  let store: ReturnType<typeof mockStorage>;
  let self = "";
  let viewer = "";
  let contributor = "";
  let workspaceId = "";
  let subjectId = "";

  beforeAll(async () => {
    const helpers = await import("./helpers");
    db = await import("@posthumous/db");
    services = await import("../../src/index");
    store = mockStorage();
    services.configureUploadStorageForTests(store.mock);
    [self, viewer, contributor] = (await Promise.all(
      ["self", "viewer", "contributor"].map((label) => helpers.fixtureAccount(helpers.fixtureIdent(`intake-${label}`, run))),
    )) as [string, string, string];
    for (const account of [self, viewer, contributor]) await helpers.attestAdult(account);
    subjectId = (
      await services.createMemorial(
        { accountId: self },
        { displayName: `Intake ${run}`, locale: "en", kind: "self", deathConfirmed: false, adultConfirmed: true },
      )
    ).subjectId;
    workspaceId = (await db.withOwner((tx) => tx.selectFrom("subjects").select("workspace_id").where("id", "=", subjectId).executeTakeFirstOrThrow())).workspace_id;
    for (const decision of ["PENDING", "VERIFIED", "ACTIVE"] as const) {
      await services.recordConsentEvent({ accountId: self }, { subjectId, purpose: "archive", version: 1, decision, policyVersion: "pilot-2026-12" });
    }
    await db.withOwner(async (tx) => {
      for (const [account, role] of [[viewer, "VIEWER"], [contributor, "CONTRIBUTOR"]] as const) {
        await tx
          .insertInto("memberships")
          .values({ workspace_id: workspaceId, account_id: account, subject_id: subjectId, role, granted_by: self, status: "ACTIVE" })
          .execute();
      }
    });
  }, 180_000);

  afterAll(async () => {
    services?.configureUploadStorageForTests(null);
    await db?.closeDb();
  });

  async function upload(accountId: string, declaredMime: string, head: Uint8Array) {
    const actor = { accountId };
    const intent = await services.createUpload(actor, subjectId, {
      kind: "IMAGE", filename: "Ảnh cưới (1).jpg", declaredMime, expectedBytes: head.length,
      rightsAssertion: "Mine.", declaredPurpose: "archive",
    });
    const key = (await db.withOwner((tx) => tx.selectFrom("blobs").select("object_key").where("id", "=", intent.blobId).executeTakeFirstOrThrow())).object_key;
    store.objects.set(key, head);
    await services.completeUpload(actor, intent.uploadId, { parts: [{ partNumber: 1, etag: "mock-etag" }] });
    return { ...intent, quarantineKey: key };
  }

  const intake = (assetId: string, uploadId: string) =>
    services.acceptUpload({ workspaceId, subjectId }, { assetId, uploadId, workflowRunId: `mock-run-${run}` });

  const assetRow = (id: string) =>
    db.withOwner((tx) => tx.selectFrom("assets").select(["state", "failure_code"]).where("id", "=", id).executeTakeFirstOrThrow());

  it("moves a checked file out of quarantine and waits for review, once", async () => {
    const sent = await upload(contributor, "image/jpeg", jpeg);
    await expect(intake(sent.assetId, sent.uploadId)).resolves.toEqual({ status: "AWAITING_REVIEW" });
    await expect(intake(sent.assetId, sent.uploadId)).resolves.toEqual({ status: "AWAITING_REVIEW" });

    expect(await assetRow(sent.assetId)).toEqual({ state: "REVIEW_REQUIRED", failure_code: null });
    const blob = await db.withOwner((tx) => tx.selectFrom("blobs").select(["state", "object_key"]).where("id", "=", sent.blobId).executeTakeFirstOrThrow());
    expect(blob).toEqual({ state: "AVAILABLE", object_key: `ws/${workspaceId}/originals/${sent.blobId}` });
    expect(store.objects.has(sent.quarantineKey)).toBe(false);
    const reviews = await db.withOwner((tx) =>
      tx.selectFrom("review_items").select(["reason", "state"]).where("target_type", "=", "ASSET").where("target_id", "=", sent.assetId).execute(),
    );
    expect(reviews).toEqual([{ reason: "new_upload", state: "OPEN" }]);
  }, 120_000);

  it("refuses a program dressed as a photo and keeps it in quarantine", async () => {
    const sent = await upload(contributor, "image/jpeg", program);
    await expect(intake(sent.assetId, sent.uploadId)).resolves.toEqual({ status: "REJECTED", reason: "executable" });
    expect(await assetRow(sent.assetId)).toEqual({ state: "FAILED", failure_code: "executable" });
    expect([...store.objects.keys()].some((key) => key === `ws/${workspaceId}/originals/${sent.blobId}`)).toBe(false);
    await expect(services.getUploadFileLink({ accountId: self }, subjectId, sent.assetId)).rejects.toMatchObject({ code: "not_found" });
    await expect(upload(contributor, "image/svg+xml", jpeg)).rejects.toMatchObject({ code: "invalid", message: "type_not_allowed" });
  }, 120_000);

  it("lets reviewers see and decide every file, and a contributor only their own", async () => {
    const mine = await upload(contributor, "image/jpeg", jpeg);
    const theirs = await upload(self, "image/jpeg", jpeg);
    await intake(mine.assetId, mine.uploadId);
    await intake(theirs.assetId, theirs.uploadId);

    const all = await services.listUploads({ accountId: self }, subjectId);
    expect(all.canReview).toBe(true);
    expect(all.uploads.map((u) => u.assetId)).toEqual(expect.arrayContaining([mine.assetId, theirs.assetId]));
    const own = await services.listUploads({ accountId: contributor }, subjectId);
    expect(own.canReview).toBe(false);
    expect(own.uploads.map((u) => u.assetId)).toContain(mine.assetId);
    expect(own.uploads.map((u) => u.assetId)).not.toContain(theirs.assetId);
    await expect(services.listUploads({ accountId: viewer }, subjectId)).rejects.toMatchObject({ code: "forbidden" });

    const link = await services.getUploadFileLink({ accountId: self }, subjectId, mine.assetId);
    expect(link.url).toContain(`originals/${mine.blobId}`);
    expect(link.url).toMatch(/name=upload-[0-9a-f]{8}\.jpg$/);
    await expect(services.getUploadFileLink({ accountId: contributor }, subjectId, theirs.assetId)).rejects.toMatchObject({ code: "not_found" });
    await expect(services.getUploadFileLink({ accountId: viewer }, subjectId, mine.assetId)).rejects.toMatchObject({ code: "forbidden" });

    // An uploaded file is not a story: the story desk neither lists nor decides it.
    const desk = await services.readStoryReview({ accountId: self }, subjectId);
    expect(JSON.stringify(desk)).not.toContain(mine.assetId);
    await expect(
      services.submitStoryReview({ accountId: self }, subjectId, mine.assetId, { approveText: true, claims: [], events: [] }),
    ).rejects.toMatchObject({ code: "not_found" });

    await expect(services.decideUpload({ accountId: contributor }, subjectId, mine.assetId, { decision: "APPROVE" })).rejects.toMatchObject({ code: "forbidden" });
    await expect(services.decideUpload({ accountId: self }, subjectId, mine.assetId, { decision: "APPROVE" })).resolves.toMatchObject({ state: "APPROVED" });
    await expect(services.decideUpload({ accountId: self }, subjectId, mine.assetId, { decision: "REJECT" })).rejects.toMatchObject({ code: "conflict" });
    await expect(services.decideUpload({ accountId: self }, subjectId, theirs.assetId, { decision: "REJECT" })).resolves.toMatchObject({ state: "REJECTED" });
    const resolved = await db.withOwner((tx) =>
      tx.selectFrom("review_items").select(["state", "decision"]).where("target_id", "=", mine.assetId).executeTakeFirstOrThrow(),
    );
    expect(resolved).toEqual({ state: "RESOLVED", decision: "APPROVE" });
    await expect(services.getUploadFileLink({ accountId: self }, subjectId, theirs.assetId)).rejects.toMatchObject({ code: "not_found" });
  }, 180_000);
});
