import {
  AssetResponseSchema,
  AuthorizePartsRequestSchema,
  CompleteUploadRequestSchema,
  CreateUploadRequestSchema,
  STORY_ADD_ROLES,
  UploadIntentResponseSchema,
  UuidSchema,
  type AssetResponse,
  type AuthorizePartsResponse,
  type CompleteUploadRequest,
  type CreateUploadRequest,
  type UploadIntentResponse,
} from "@posthumous/contracts";
import type { Tx } from "@posthumous/db";
import { quarantineObjectKey, uuidv7 } from "@posthumous/storage";
import { z } from "zod";
import { buildAbacBundle, requireAbac } from "./abac-context";
import { ServiceError } from "./errors";
import { isAllowedUploadType } from "./upload-types";
import { runMutation, runRead } from "./execute";
import { recordUploadDigest } from "./upload-digest";
import { claimCompletion, releaseCompletion } from "./upload-claim";
import { planParts, partSizeFor, claimedPartsMatchListed, UPLOAD_TTL_MS } from "./upload-plan";
import { uploadStorage } from "./upload-storage";
import type { ServiceActor, ServiceOpts } from "./types";

/**
 * Resumable uploads into quarantine. Bytes land in a `quarantine/` object that no route reads back.
 * Completion hashes the stored object on the server, so the client's copy is never trusted.
 * Nothing here promotes a quarantined object; the ingest-asset workflow holds it at QUARANTINED.
 */

const ADD = new Set<string>(STORY_ADD_ROLES);
const PRIVILEGED_READ = new Set<string>(["OWNER", "SUBJECT", "EXECUTOR", "REVIEWER"]);
const CONTENT_TYPE_FALLBACK = "application/octet-stream";

export type UploadPartsView = {
  uploadId: string;
  state: string;
  expectedBytes: number;
  partSizeBytes: number;
  expiresAt: Date;
  parts: Array<{ partNumber: number; etag: string; size: number }>;
  requestId: string;
};

export type CompletedUpload = {
  workspaceId: string;
  subjectId: string;
  uploadId: string;
  asset: AssetResponse;
};

export type AssetStatusView = {
  id: string;
  subjectId: string;
  kind: string;
  state: string;
  contentSha256: string | null;
  failureCode: string | null;
  requestId: string;
};

type Row = Record<string, unknown>;

function assertUploadId(id: string): void {
  if (!UuidSchema.safeParse(id).success) throw new ServiceError("invalid", "invalid_upload_id");
}

async function assertContributor(
  tx: Tx,
  actor: ServiceActor,
  subjectId: string,
  action: string,
): Promise<{ workspaceId: string }> {
  const bundle = await buildAbacBundle(tx, actor.accountId, subjectId, { sessionFingerprint: actor.sessionFingerprint });
  if (!bundle) throw new ServiceError("not_found", "subject_not_found");
  if (!bundle.actor.roles.some((role) => ADD.has(role))) throw new ServiceError("forbidden", "role_insufficient");
  const { workspaceId } = await requireAbac(
    tx,
    actor.accountId,
    subjectId,
    "contribute",
    {
      action,
      targetType: "subject",
      targetId: subjectId,
      traceId: actor.traceId,
      sessionFingerprint: actor.sessionFingerprint,
    },
    { assigned: true },
  );
  return { workspaceId };
}

/** Only the account that opened an upload may use its parts, completion or abort. RLS hides other rows as not_found. */
async function loadOwnUpload(tx: Tx, actor: ServiceActor, uploadId: string): Promise<Row> {
  const upload = (await tx
    .selectFrom("uploads")
    .selectAll()
    .where("id", "=", uploadId)
    .executeTakeFirst()) as Row | undefined;
  if (!upload || upload.created_by !== actor.accountId) throw new ServiceError("not_found", "upload_not_found");
  return upload;
}

async function loadBlob(tx: Tx, blobId: unknown): Promise<Row> {
  return (await tx.selectFrom("blobs").selectAll().where("id", "=", String(blobId)).executeTakeFirstOrThrow()) as Row;
}

async function loadAsset(tx: Tx, assetId: unknown): Promise<Row> {
  return (await tx.selectFrom("assets").selectAll().where("id", "=", String(assetId)).executeTakeFirstOrThrow()) as Row;
}

function assertOpen(upload: Row): void {
  if (upload.state !== "OPEN") throw new ServiceError("conflict", "upload_not_open");
  if (new Date(upload.expires_at as Date).getTime() <= Date.now()) throw new ServiceError("conflict", "upload_expired");
}

function assetView(asset: Row, requestId: string): AssetResponse {
  return AssetResponseSchema.parse({
    id: asset.id,
    subjectId: asset.subject_id,
    kind: asset.kind,
    state: asset.state,
    contentSha256: (asset.content_sha256 as string | null | undefined) ?? null,
    requestId,
  });
}

/**
 * Asset state for the status page. Only the uploader and privileged roles see it; everyone else gets not_found,
 * so the page never confirms that an upload exists. No object key, byte or download link is returned.
 */
export async function getAssetStatus(actor: ServiceActor, subjectId: string, assetId: string): Promise<AssetStatusView> {
  assertUploadId(subjectId);
  assertUploadId(assetId);
  return runRead(actor, async ({ requestId, tx }) => {
    const bundle = await buildAbacBundle(tx, actor.accountId, subjectId, { sessionFingerprint: actor.sessionFingerprint });
    if (!bundle) throw new ServiceError("not_found", "asset_not_found");
    const asset = (await tx
      .selectFrom("assets")
      .selectAll()
      .where("id", "=", assetId)
      .where("subject_id", "=", subjectId)
      .executeTakeFirst()) as Row | undefined;
    const privileged = bundle.actor.roles.some((role) => PRIVILEGED_READ.has(role));
    if (!asset || (asset.uploader_id !== actor.accountId && !privileged)) throw new ServiceError("not_found", "asset_not_found");
    return {
      id: String(asset.id),
      subjectId,
      kind: String(asset.kind),
      state: String(asset.state),
      contentSha256: (asset.content_sha256 as string | null | undefined) ?? null,
      failureCode: (asset.failure_code as string | null | undefined) ?? null,
      requestId,
    };
  });
}

export async function createUpload(
  actor: ServiceActor,
  subjectId: string,
  body: unknown,
  opts?: ServiceOpts,
): Promise<UploadIntentResponse> {
  const input = { ...(typeof body === "object" && body !== null ? body : {}), subjectId } as CreateUploadRequest;
  return runMutation(
    actor,
    input,
    CreateUploadRequestSchema,
    opts,
    { route: "POST /api/v1/memorials/:subjectId/uploads", auditAction: "upload.create", targetType: "subject", targetId: subjectId },
    {
      body: async (tx, requestId, v, audit) => {
        const { workspaceId } = await assertContributor(tx, actor, subjectId, "upload.create");
        audit.setWorkspaceId(workspaceId);
        // Refused here so no bytes are sent; the intake step checks the bytes themselves.
        if (!isAllowedUploadType(v.declaredMime)) throw new ServiceError("invalid", "type_not_allowed");

        if (v.audienceId) {
          const audience = await tx
            .selectFrom("audiences")
            .select("id")
            .where("id", "=", v.audienceId)
            .where("subject_id", "=", subjectId)
            .where("status", "=", "ACTIVE")
            .executeTakeFirst();
          if (!audience) throw new ServiceError("invalid", "audience_not_found");
        }

        const uploadId = uuidv7();
        const assetId = uuidv7();
        const blobId = uuidv7();
        const partSizeBytes = partSizeFor(v.expectedBytes);
        const objectKey = quarantineObjectKey(workspaceId, uploadId, blobId);
        const bucket = uploadStorage().bucket();
        const expiresAt = new Date(Date.now() + UPLOAD_TTL_MS);

        const { uploadId: s3UploadId } = await uploadStorage().createMultipart({
          bucket,
          key: objectKey,
          expectedBytes: v.expectedBytes,
          partSizeBytes,
          contentType: v.declaredMime || CONTENT_TYPE_FALLBACK,
        });

        await tx
          .insertInto("blobs")
          .values({
            id: blobId,
            workspace_id: workspaceId,
            bucket,
            object_key: objectKey,
            state: "PENDING",
            mime: v.declaredMime,
            sha256: null,
            size_bytes: null,
            uploader_account_id: actor.accountId,
          })
          .execute();
        await tx
          .insertInto("assets")
          .values({
            id: assetId,
            workspace_id: workspaceId,
            subject_id: subjectId,
            uploader_id: actor.accountId,
            kind: v.kind,
            original_blob_id: blobId,
            source_origin: "UPLOAD",
            original_filename: v.filename,
            declared_purpose: v.declaredPurpose,
            rights_assertion: v.rightsAssertion,
            audience_id: v.audienceId ?? null,
            state: "UPLOADING",
            content_sha256: null,
          })
          .execute();
        await tx
          .insertInto("uploads")
          .values({
            id: uploadId,
            workspace_id: workspaceId,
            subject_id: subjectId,
            asset_id: assetId,
            blob_id: blobId,
            s3_upload_id: s3UploadId,
            part_size_bytes: partSizeBytes,
            expected_bytes: v.expectedBytes,
            declared_mime: v.declaredMime,
            state: "OPEN",
            created_by: actor.accountId,
            expires_at: expiresAt,
          })
          .execute();

        return UploadIntentResponseSchema.parse({
          uploadId,
          assetId,
          blobId,
          partSizeBytes,
          expiresAt: expiresAt.toISOString(),
          requestId,
        });
      },
    },
  );
}

export async function listUploadParts(actor: ServiceActor, uploadId: string): Promise<UploadPartsView> {
  assertUploadId(uploadId);
  return runRead(actor, async ({ requestId, tx }) => {
    const upload = await loadOwnUpload(tx, actor, uploadId);
    await assertContributor(tx, actor, upload.subject_id as string, "upload.parts");
    assertOpen(upload);
    const blob = await loadBlob(tx, upload.blob_id);
    const listed = await uploadStorage().listParts({
      bucket: blob.bucket as string,
      key: blob.object_key as string,
      uploadId: upload.s3_upload_id as string,
    });
    return {
      uploadId,
      state: upload.state as string,
      expectedBytes: Number(upload.expected_bytes),
      partSizeBytes: Number(upload.part_size_bytes),
      expiresAt: upload.expires_at as Date,
      parts: listed.map((p) => ({ partNumber: p.partNumber, etag: p.etag, size: p.size })),
      requestId,
    };
  });
}

export async function signUploadParts(
  actor: ServiceActor,
  uploadId: string,
  body: unknown,
): Promise<AuthorizePartsResponse> {
  assertUploadId(uploadId);
  const parsed = AuthorizePartsRequestSchema.parse({ ...(body as object), uploadId });
  return runRead(actor, async ({ requestId, tx }) => {
    const upload = await loadOwnUpload(tx, actor, uploadId);
    await assertContributor(tx, actor, upload.subject_id as string, "upload.parts");
    assertOpen(upload);
    const plan = planParts(Number(upload.expected_bytes), Number(upload.part_size_bytes));
    const numbers = [...new Set(parsed.partNumbers)];
    if (numbers.some((n) => n < 1 || n > plan.count)) throw new ServiceError("invalid", "part_out_of_range");
    const blob = await loadBlob(tx, upload.blob_id);
    const parts = [];
    for (const partNumber of numbers) {
      const { url } = await uploadStorage().presignPart({
        bucket: blob.bucket as string,
        key: blob.object_key as string,
        uploadId: upload.s3_upload_id as string,
        partNumber,
        contentLength: plan.sizeOf(partNumber),
      });
      parts.push({ partNumber, url });
    }
    return { uploadId, parts, requestId };
  });
}

/** Reads and checks the upload. Storage work happens after this transaction has closed. */
async function prepareCompletion(actor: ServiceActor, uploadId: string) {
  return runRead(actor, async ({ requestId, tx }) => {
    const upload = await loadOwnUpload(tx, actor, uploadId);
    const { workspaceId } = await assertContributor(tx, actor, upload.subject_id as string, "upload.complete");
    const subjectId = upload.subject_id as string;
    if (upload.state === "COMPLETED") {
      const asset = await loadAsset(tx, upload.asset_id);
      return { done: { workspaceId, subjectId, uploadId, asset: assetView(asset, requestId) } satisfies CompletedUpload };
    }
    assertOpen(upload);
    const blob = await loadBlob(tx, upload.blob_id);
    return {
      location: { bucket: blob.bucket as string, key: blob.object_key as string, uploadId: upload.s3_upload_id as string },
      expectedBytes: Number(upload.expected_bytes),
    };
  });
}

/**
 * Joins the parts and hashes the stored object. A retry after a failed write finds no multipart session left, so the
 * assembled object is hashed directly: the size and checksum always come from what storage holds.
 */
async function assembleAndHash(
  location: { bucket: string; key: string; uploadId: string },
  expectedBytes: number,
  claimed: CompleteUploadRequest["parts"],
): Promise<{ sha256Hex: string; sizeBytes: number }> {
  const storage = uploadStorage();
  const listed = await storage.listParts(location).catch(() => null);
  if (listed) {
    if (!claimedPartsMatchListed(claimed, listed)) throw new ServiceError("invalid", "parts_mismatch");
    try {
      await storage.completeFromListed({ ...location, expectedBytes });
    } catch {
      throw new ServiceError("invalid", "upload_incomplete");
    }
  }
  const digest = await storage.hashObject({ bucket: location.bucket, key: location.key }).catch(() => null);
  if (!digest) throw new ServiceError("invalid", "upload_incomplete");
  if (digest.sizeBytes !== expectedBytes) throw new ServiceError("invalid", "size_mismatch");
  return digest;
}

export async function completeUpload(
  actor: ServiceActor,
  uploadId: string,
  body: unknown,
  opts?: ServiceOpts,
): Promise<CompletedUpload> {
  assertUploadId(uploadId);
  const input = CompleteUploadRequestSchema.parse({ ...(body as object), uploadId }) as CompleteUploadRequest;
  const prepared = await prepareCompletion(actor, uploadId);
  if (prepared.done) return prepared.done;
  if (!(await runRead(actor, async ({ tx }) => claimCompletion(tx, uploadId)))) {
    throw new ServiceError("conflict", "upload_completing");
  }
  try {
    const digest = await assembleAndHash(prepared.location, prepared.expectedBytes, input.parts);
    return await recordCompletion(actor, uploadId, input, digest, opts);
  } catch (err) {
    await runRead(actor, async ({ tx }) => releaseCompletion(tx, uploadId));
    throw err;
  }
}

async function recordCompletion(
  actor: ServiceActor,
  uploadId: string,
  input: CompleteUploadRequest,
  digest: { sha256Hex: string; sizeBytes: number },
  opts: ServiceOpts | undefined,
): Promise<CompletedUpload> {
  return runMutation(
    actor,
    input,
    CompleteUploadRequestSchema,
    opts,
    { route: "POST /api/v1/uploads/:id/complete", auditAction: "upload.complete", targetType: "upload", targetId: uploadId },
    {
      body: async (tx, requestId, _v, audit) => {
        const upload = await loadOwnUpload(tx, actor, uploadId);
        const { workspaceId } = await assertContributor(tx, actor, upload.subject_id as string, "upload.complete");
        audit.setWorkspaceId(workspaceId);
        const asset = await loadAsset(tx, upload.asset_id);
        const subjectId = upload.subject_id as string;

        // Another request may have completed or aborted it while the object was being hashed.
        if (upload.state !== "COMPLETED") {
          assertOpen(upload);
          if (!(await recordUploadDigest(tx, uploadId, digest.sha256Hex, digest.sizeBytes))) {
            throw new ServiceError("conflict", "upload_not_open");
          }
          await tx.updateTable("assets").set({ content_sha256: digest.sha256Hex }).where("id", "=", String(asset.id)).execute();
          await tx.updateTable("uploads").set({ state: "COMPLETED", completed_at: new Date() }).where("id", "=", uploadId).execute();
        }

        const fresh = await loadAsset(tx, asset.id);
        return { workspaceId, subjectId, uploadId, asset: assetView(fresh, requestId) } as CompletedUpload & Record<string, unknown>;
      },
    },
  ) as Promise<CompletedUpload>;
}

const AbortInput = z.strictObject({ uploadId: UuidSchema });

export async function abortUpload(
  actor: ServiceActor,
  uploadId: string,
  opts?: ServiceOpts,
): Promise<{ uploadId: string; state: "ABORTED"; requestId: string }> {
  assertUploadId(uploadId);
  return runMutation(
    actor,
    { uploadId },
    AbortInput,
    opts,
    { route: "POST /api/v1/uploads/:id/abort", auditAction: "upload.abort", targetType: "upload", targetId: uploadId },
    {
      body: async (tx, requestId) => {
        // The creator may always abort, so a cleanup still works after a role change.
        const upload = await loadOwnUpload(tx, actor, uploadId);
        if (upload.state === "ABORTED") return { uploadId, state: "ABORTED", requestId };
        if (upload.state !== "OPEN") throw new ServiceError("conflict", "upload_not_open");
        const blob = await loadBlob(tx, upload.blob_id);
        await uploadStorage().abort({
          bucket: blob.bucket as string,
          key: blob.object_key as string,
          uploadId: upload.s3_upload_id as string,
        });
        await tx.updateTable("uploads").set({ state: "ABORTED" }).where("id", "=", uploadId).execute();
        await tx
          .updateTable("assets")
          .set({ state: "FAILED", failure_code: "upload_aborted" })
          .where("id", "=", String(upload.asset_id))
          .where("state", "=", "UPLOADING")
          .execute();
        return { uploadId, state: "ABORTED", requestId };
      },
    },
  ) as Promise<{ uploadId: string; state: "ABORTED"; requestId: string }>;
}
