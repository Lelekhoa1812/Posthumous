import { FatalError, getWorkflowMetadata } from "workflow";
import { withJob } from "@posthumous/db";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type IngestAssetInput = {
  workspaceId: string;
  subjectId: string;
  assetId: string;
  uploadId: string;
};

export type IngestAssetResult =
  | { status: "HELD"; reason: "upload_incomplete" | "checksum_missing" | "state_closed" }
  | { status: "QUARANTINED"; reason: "no_scanner" };

function assertIds(input: IngestAssetInput): void {
  for (const value of [input.workspaceId, input.subjectId, input.assetId, input.uploadId]) {
    if (!UUID_RE.test(value)) throw new FatalError("invalid_id");
  }
}

/** Confirm the upload finished and the server hash is stored. Does not promote the asset. */
async function verifyUpload(input: IngestAssetInput): Promise<
  { status: "READY" } | { status: "HELD"; reason: "upload_incomplete" | "checksum_missing" | "state_closed" }
> {
  "use step";
  assertIds(input);
  const outcome = await withJob(
    { workspaceId: input.workspaceId, subjectId: input.subjectId },
    async (tx) => {
      const asset = await tx
        .selectFrom("assets")
        .select(["state", "original_blob_id"])
        .where("id", "=", input.assetId)
        .where("workspace_id", "=", input.workspaceId)
        .where("subject_id", "=", input.subjectId)
        .executeTakeFirst();
      if (!asset) throw new FatalError("asset_missing");
      if (asset.state !== "UPLOADING" && asset.state !== "QUARANTINED") {
        return { status: "HELD" as const, reason: "state_closed" as const };
      }
      const upload = await tx
        .selectFrom("uploads")
        .select(["state", "blob_id"])
        .where("id", "=", input.uploadId)
        .where("workspace_id", "=", input.workspaceId)
        .where("asset_id", "=", input.assetId)
        .executeTakeFirst();
      if (!upload) throw new FatalError("upload_missing");
      if (upload.state !== "COMPLETED") {
        return { status: "HELD" as const, reason: "upload_incomplete" as const };
      }
      if (asset.original_blob_id !== upload.blob_id) throw new FatalError("blob_mismatch");
      const blob = await tx
        .selectFrom("blobs")
        .select(["sha256"])
        .where("id", "=", upload.blob_id)
        .where("workspace_id", "=", input.workspaceId)
        .executeTakeFirst();
      if (!blob?.sha256) return { status: "HELD" as const, reason: "checksum_missing" as const };
      return { status: "READY" as const };
    },
  );
  console.info("ingest-asset.verify-upload", outcome.status === "READY" ? "ready" : outcome.reason);
  return outcome;
}

/**
 * No malware scanner is deployed. The asset stays QUARANTINED and a review item is opened.
 * Repeating the step does not open a second item.
 */
async function quarantineHold(input: IngestAssetInput): Promise<IngestAssetResult> {
  "use step";
  assertIds(input);
  const { workflowRunId } = getWorkflowMetadata();
  await withJob({ workspaceId: input.workspaceId, subjectId: input.subjectId }, async (tx) => {
    await tx
      .updateTable("assets")
      .set({ state: "QUARANTINED", failure_code: "no_scanner" })
      .where("id", "=", input.assetId)
      .where("workspace_id", "=", input.workspaceId)
      .where("subject_id", "=", input.subjectId)
      .where("state", "in", ["UPLOADING", "QUARANTINED"])
      .execute();
    const asset = await tx
      .selectFrom("assets")
      .select(["original_blob_id", "state"])
      .where("id", "=", input.assetId)
      .executeTakeFirst();
    if (!asset || asset.state !== "QUARANTINED") throw new FatalError("quarantine_rejected");
    if (asset.original_blob_id) {
      await tx
        .updateTable("blobs")
        .set({ state: "QUARANTINED" })
        .where("id", "=", asset.original_blob_id)
        .where("workspace_id", "=", input.workspaceId)
        .where("state", "in", ["PENDING", "QUARANTINED"])
        .execute();
    }
    await tx
      .insertInto("review_items")
      .values({
        workspace_id: input.workspaceId,
        subject_id: input.subjectId,
        target_type: "ASSET",
        target_id: input.assetId,
        reason: "no_scanner",
        priority: 2,
      })
      .onConflict((oc) => oc.doNothing())
      .execute();
    await tx
      .insertInto("workflow_jobs")
      .values({
        workspace_id: input.workspaceId,
        subject_id: input.subjectId,
        type: "ingest-asset",
        idempotency_key: `ingest-asset:${input.assetId}`,
        workflow_run_id: workflowRunId,
        state: "POLICY_HOLD",
        error_code: "no_scanner",
        attempts: 1,
        progress: { stage: "quarantine-hold" },
      })
      .onConflict((oc) =>
        oc.column("idempotency_key").doUpdateSet({
          state: "POLICY_HOLD",
          error_code: "no_scanner",
          progress: { stage: "quarantine-hold" },
        }),
      )
      .execute();
  });
  console.info("ingest-asset.quarantine-hold", "no_scanner");
  return { status: "QUARANTINED", reason: "no_scanner" };
}

/** B02 skeleton. A conversational turn is not this workflow. */
export async function ingestAsset(input: IngestAssetInput): Promise<IngestAssetResult> {
  "use workflow";
  console.info("ingest-asset.start");
  const verified = await verifyUpload(input);
  if (verified.status === "HELD") return verified;
  return quarantineHold(input);
}
