import { FatalError, getWorkflowMetadata } from "workflow";
import { ServiceError, acceptUpload, type IntakeResult } from "@posthumous/services";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type IngestAssetInput = {
  workspaceId: string;
  subjectId: string;
  assetId: string;
  uploadId: string;
};

export type IngestAssetResult = IntakeResult;

function assertIds(input: IngestAssetInput): void {
  for (const value of [input.workspaceId, input.subjectId, input.assetId, input.uploadId]) {
    if (!UUID_RE.test(value)) throw new FatalError("invalid_id");
  }
}

/** Check the file's type, move it out of quarantine and open its review. A storage error is retried. */
async function intake(input: IngestAssetInput): Promise<IngestAssetResult> {
  "use step";
  assertIds(input);
  const { workflowRunId } = getWorkflowMetadata();
  try {
    const result = await acceptUpload(
      { workspaceId: input.workspaceId, subjectId: input.subjectId },
      { assetId: input.assetId, uploadId: input.uploadId, workflowRunId },
    );
    console.info("ingest-asset.intake", result.status === "AWAITING_REVIEW" ? result.status : result.reason);
    return result;
  } catch (err) {
    if (err instanceof ServiceError) throw new FatalError(err.message);
    throw err;
  }
}

/** A conversational turn is not this workflow. */
export async function ingestAsset(input: IngestAssetInput): Promise<IngestAssetResult> {
  "use workflow";
  console.info("ingest-asset.start");
  return intake(input);
}
