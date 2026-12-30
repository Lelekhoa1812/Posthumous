import { UploadDecisionRequestSchema, type UploadDecisionRequest } from "@posthumous/contracts";
import { sql, withJob, type Tx } from "@posthumous/db";
import { requireAbac } from "./abac-context";
import { ServiceError } from "./errors";
import { runMutation, runRead } from "./execute";
import type { ServiceActor, ServiceOpts } from "./types";
import { uploadStorage } from "./upload-storage";
import { TYPE_HEAD_BYTES, extensionForUploadType, uploadTypeProblem, type UploadTypeProblem } from "./upload-types";

/**
 * What happens to a finished upload, without a malware scanner (ADR 0250): the file's first bytes are checked
 * against its declared type, it moves out of quarantine, and a steward or reviewer keeps or removes it.
 */

const REVIEW = new Set(["OWNER", "SUBJECT", "EXECUTOR", "REVIEWER"]);
const ADD = new Set(["OWNER", "SUBJECT", "EXECUTOR", "CONTRIBUTOR"]);
const OPENABLE = ["REVIEW_REQUIRED", "APPROVED"];
const LIST_LIMIT = 100;

export type IntakeResult =
  | { status: "AWAITING_REVIEW" }
  | { status: "REJECTED"; reason: UploadTypeProblem }
  | { status: "HELD"; reason: "upload_incomplete" | "checksum_missing" | "state_closed" };

type Scope = { workspaceId: string; subjectId: string };
type IntakeInput = { assetId: string; uploadId: string; workflowRunId: string };

const TYPE_PROBLEMS = new Set<string>(["type_not_allowed", "executable", "type_mismatch"]);

async function recordJob(
  tx: Tx,
  scope: Scope,
  input: IntakeInput,
  state: "SUCCEEDED" | "FAILED_PERMANENT",
  errorCode: string | null,
): Promise<void> {
  const progress = { stage: "upload-intake" };
  await tx
    .insertInto("workflow_jobs")
    .values({
      workspace_id: scope.workspaceId,
      subject_id: scope.subjectId,
      type: "ingest-asset",
      idempotency_key: `ingest-asset:${input.assetId}`,
      workflow_run_id: input.workflowRunId,
      state,
      error_code: errorCode,
      attempts: 1,
      progress,
    })
    .onConflict((oc) => oc.column("idempotency_key").doUpdateSet({ state, error_code: errorCode, progress }))
    .execute();
}

/** Durable-job step. Safe to repeat: a second run reports the same outcome and opens no second review. */
export async function acceptUpload(scope: Scope, input: IntakeInput): Promise<IntakeResult> {
  const found = await withJob(scope, async (tx) => {
    const asset = await tx
      .selectFrom("assets")
      .select(["state", "failure_code", "original_blob_id"])
      .where("id", "=", input.assetId)
      .where("workspace_id", "=", scope.workspaceId)
      .where("subject_id", "=", scope.subjectId)
      .executeTakeFirst();
    const upload = await tx
      .selectFrom("uploads")
      .select(["state", "blob_id", "declared_mime"])
      .where("id", "=", input.uploadId)
      .where("workspace_id", "=", scope.workspaceId)
      .where("asset_id", "=", input.assetId)
      .executeTakeFirst();
    if (!asset || !upload || asset.original_blob_id !== upload.blob_id) throw new ServiceError("not_found", "upload_missing");
    const blob = await tx
      .selectFrom("blobs")
      .select(["id", "bucket", "object_key", "sha256"])
      .where("id", "=", upload.blob_id)
      .where("workspace_id", "=", scope.workspaceId)
      .executeTakeFirstOrThrow();
    return { asset, upload, blob };
  });
  const { asset, upload, blob } = found;

  if (asset.state === "REVIEW_REQUIRED") return { status: "AWAITING_REVIEW" };
  if (asset.state === "FAILED" && asset.failure_code && TYPE_PROBLEMS.has(asset.failure_code)) {
    return { status: "REJECTED", reason: asset.failure_code as UploadTypeProblem };
  }
  if (asset.state !== "UPLOADING" && asset.state !== "QUARANTINED") return { status: "HELD", reason: "state_closed" };
  if (upload.state !== "COMPLETED") return { status: "HELD", reason: "upload_incomplete" };
  if (!blob.sha256) return { status: "HELD", reason: "checksum_missing" };

  const storage = uploadStorage();
  const promoted = blob.object_key.includes("originals/");
  const head = await storage.readHead({ bucket: blob.bucket, key: blob.object_key, bytes: TYPE_HEAD_BYTES });
  const problem = uploadTypeProblem(upload.declared_mime ?? "", head);

  if (problem) {
    await withJob(scope, async (tx) => {
      await tx
        .updateTable("assets")
        .set({ state: "FAILED", failure_code: problem })
        .where("id", "=", input.assetId)
        .where("state", "in", ["UPLOADING", "QUARANTINED"])
        .execute();
      await tx.updateTable("blobs").set({ state: "QUARANTINED" }).where("id", "=", blob.id).where("state", "=", "PENDING").execute();
      await recordJob(tx, scope, input, "FAILED_PERMANENT", problem);
    });
    return { status: "REJECTED", reason: problem };
  }

  // Copy first, record second, delete last: a crash at any point leaves a file the next run can still find.
  const destKey = promoted
    ? blob.object_key
    : (await storage.copyToOriginals({ bucket: blob.bucket, workspaceId: scope.workspaceId, uploadId: input.uploadId, blobId: blob.id }))
        .destKey;
  await withJob(scope, async (tx) => {
    await tx.updateTable("blobs").set({ object_key: destKey, state: "AVAILABLE" }).where("id", "=", blob.id).execute();
    const moved = await tx
      .updateTable("assets")
      .set({ state: "REVIEW_REQUIRED", failure_code: null })
      .where("id", "=", input.assetId)
      .where("state", "in", ["UPLOADING", "QUARANTINED"])
      .returning("id")
      .executeTakeFirst();
    if (!moved) return;
    await tx
      .insertInto("review_items")
      .values({
        workspace_id: scope.workspaceId,
        subject_id: scope.subjectId,
        target_type: "ASSET",
        target_id: input.assetId,
        reason: "new_upload",
        priority: 2,
      })
      .onConflict((oc) => oc.doNothing())
      .execute();
    await recordJob(tx, scope, input, "SUCCEEDED", null);
  });
  if (!promoted) await storage.discard({ bucket: blob.bucket, key: blob.object_key });
  return { status: "AWAITING_REVIEW" };
}

async function uploadAccess(tx: Tx, actor: ServiceActor, subjectId: string, action: string) {
  const subject = await tx.selectFrom("subjects").select(["workspace_id"]).where("id", "=", subjectId).executeTakeFirst();
  if (!subject) throw new ServiceError("not_found", "subject_not_found");
  const rows = await tx
    .selectFrom("memberships")
    .select(["role", "subject_id"])
    .where("account_id", "=", actor.accountId)
    .where("workspace_id", "=", subject.workspace_id)
    .where("status", "=", "ACTIVE")
    .execute();
  const roles = rows.filter((row) => row.subject_id === null || row.subject_id === subjectId).map((row) => row.role);
  const canReview = roles.some((role) => REVIEW.has(role));
  if (!canReview && !roles.some((role) => ADD.has(role))) throw new ServiceError("forbidden", "role_insufficient");
  await requireAbac(
    tx,
    actor.accountId,
    subjectId,
    canReview ? "review_evidence" : "contribute",
    { action, targetType: "subject", targetId: subjectId, traceId: actor.traceId, sessionFingerprint: actor.sessionFingerprint },
    { assigned: true },
  );
  return { workspaceId: subject.workspace_id, canReview };
}

export type UploadListItem = {
  assetId: string;
  kind: string;
  state: string;
  failureCode: string | null;
  filename: string | null;
  sizeBytes: number;
  createdAt: string;
  mine: boolean;
};

export type UploadListView = { canReview: boolean; uploads: UploadListItem[] };

/** Reviewers see every uploaded file of the memorial; a contributor sees their own. */
export async function listUploads(actor: ServiceActor, subjectId: string): Promise<UploadListView> {
  return runRead(actor, async ({ tx }) => {
    const { canReview } = await uploadAccess(tx, actor, subjectId, "upload.list");
    let query = tx
      .selectFrom("assets")
      .innerJoin("uploads", "uploads.asset_id", "assets.id")
      .select([
        "assets.id as asset_id",
        "assets.kind",
        "assets.state",
        "assets.failure_code",
        "assets.original_filename",
        "assets.uploader_id",
        "assets.created_at",
        "uploads.expected_bytes",
      ])
      .where("assets.subject_id", "=", subjectId)
      .where("assets.state", "not in", ["DELETED", "DELETION_PENDING"])
      .orderBy("assets.created_at", "desc")
      .limit(LIST_LIMIT);
    if (!canReview) query = query.where("assets.uploader_id", "=", actor.accountId);
    const rows = await query.execute();
    return {
      canReview,
      uploads: rows.map((row) => ({
        assetId: row.asset_id,
        kind: row.kind,
        state: row.state,
        failureCode: row.failure_code,
        filename: row.original_filename,
        sizeBytes: Number(row.expected_bytes),
        createdAt: new Date(row.created_at).toISOString(),
        mine: row.uploader_id === actor.accountId,
      })),
    };
  });
}

/** A short download link. The file is always saved, never shown in the page. */
export async function getUploadFileLink(
  actor: ServiceActor,
  subjectId: string,
  assetId: string,
): Promise<{ url: string; expiresInSeconds: number }> {
  const file = await runRead(actor, async ({ tx }) => {
    const { canReview } = await uploadAccess(tx, actor, subjectId, "upload.download");
    const row = await tx
      .selectFrom("assets")
      .innerJoin("uploads", "uploads.asset_id", "assets.id")
      .innerJoin("blobs", "blobs.id", "assets.original_blob_id")
      .select(["assets.state", "assets.uploader_id", "uploads.declared_mime", "blobs.bucket", "blobs.object_key"])
      .where("assets.id", "=", assetId)
      .where("assets.subject_id", "=", subjectId)
      .executeTakeFirst();
    if (!row || !OPENABLE.includes(row.state) || (!canReview && row.uploader_id !== actor.accountId)) {
      throw new ServiceError("not_found", "file_not_found");
    }
    return row;
  });
  return uploadStorage().presignDownload({
    bucket: file.bucket,
    key: file.object_key,
    filename: `upload-${assetId.slice(-8)}.${extensionForUploadType(file.declared_mime ?? "")}`,
  });
}

export async function decideUpload(
  actor: ServiceActor,
  subjectId: string,
  assetId: string,
  body: unknown,
  opts?: ServiceOpts,
): Promise<{ assetId: string; state: "APPROVED" | "REJECTED"; policyEpoch: number }> {
  const input = { ...(typeof body === "object" && body !== null ? body : {}), subjectId, assetId } as UploadDecisionRequest;
  return runMutation(
    actor,
    input,
    UploadDecisionRequestSchema,
    opts,
    { route: "upload.decide", auditAction: "upload.decide", targetType: "asset", targetId: assetId },
    {
      body: async (tx, _requestId, v, audit) => {
        const { workspaceId, canReview } = await uploadAccess(tx, actor, v.subjectId, "upload.decide");
        if (!canReview) throw new ServiceError("forbidden", "role_insufficient");
        audit.setWorkspaceId(workspaceId);
        const asset = await tx
          .selectFrom("assets")
          .select(["state"])
          .where("id", "=", v.assetId)
          .where("subject_id", "=", v.subjectId)
          .where("id", "in", (eb) => eb.selectFrom("uploads").select("asset_id").where("asset_id", "=", v.assetId))
          .forUpdate()
          .executeTakeFirst();
        if (!asset) throw new ServiceError("not_found", "file_not_found");
        if (asset.state !== "REVIEW_REQUIRED") throw new ServiceError("conflict", "already_decided");
        const state = v.decision === "APPROVE" ? ("APPROVED" as const) : ("REJECTED" as const);
        await tx.updateTable("assets").set({ state }).where("id", "=", v.assetId).execute();
        await tx
          .updateTable("review_items")
          .set({ state: "RESOLVED", decision: v.decision, reviewer_id: actor.accountId, resolved_at: new Date() })
          .where("target_type", "=", "ASSET")
          .where("target_id", "=", v.assetId)
          .where("state", "in", ["OPEN", "ASSIGNED"])
          .execute();
        const bumped = await sql<{ epoch: number }>`
          select app.bump_policy_epoch(${v.subjectId}::uuid, ${"upload.decide"}) as epoch
        `.execute(tx);
        const policyEpoch = Number(bumped.rows[0]?.epoch ?? 0);
        audit.setPolicyEpoch(policyEpoch);
        return { assetId: v.assetId, state, policyEpoch };
      },
    },
  );
}
