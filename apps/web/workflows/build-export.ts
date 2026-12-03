import { FatalError } from "workflow";
import { buildSubjectExportArchive, claimExportForBuild, type ExportJobInput } from "@posthumous/services";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type BuildExportInput = ExportJobInput;

export type BuildExportResult = { status: "SKIPPED" } | { status: "READY" } | { status: "FAILED"; failureCode: string };

function assertIds(input: BuildExportInput): void {
  for (const value of [input.workspaceId, input.subjectId, input.exportId]) {
    if (!UUID_RE.test(value)) throw new FatalError("invalid_id");
  }
}

/** REQUESTED to BUILDING. A repeated run finds the export already past REQUESTED and stops. */
async function claimBuild(input: BuildExportInput): Promise<boolean> {
  "use step";
  assertIds(input);
  return claimExportForBuild(input);
}

/**
 * Builds and stores the archive. Build problems come back as FAILED with a fixed code and are not thrown, so the step
 * does not retry a build that cannot succeed. Storage errors are also recorded as FAILED; the requester starts again.
 */
async function buildArchive(input: BuildExportInput): Promise<BuildExportResult> {
  "use step";
  assertIds(input);
  const outcome = await buildSubjectExportArchive(input);
  console.info("export.build", outcome.status === "READY" ? "ready" : outcome.failureCode);
  if (outcome.status === "READY") return { status: "READY" };
  return { status: "FAILED", failureCode: outcome.failureCode };
}

/**
 * Durable subject export (F08). One export per run. Object keys are scoped to the workspace and subject, and the
 * archive expires after EXPORT_RETENTION_DAYS (a sweep that deletes expired objects is a follow-up).
 */
export async function buildSubjectExport(input: BuildExportInput): Promise<BuildExportResult> {
  "use workflow";
  console.info("export.start");
  const claimed = await claimBuild(input);
  if (!claimed) return { status: "SKIPPED" };
  return buildArchive(input);
}
