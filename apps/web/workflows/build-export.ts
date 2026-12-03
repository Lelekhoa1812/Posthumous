import { FatalError } from "workflow";
import { buildSubjectExportArchive, claimExportForBuild, markExportFailed, type ExportClaimOutcome, type ExportJobInput } from "@posthumous/services";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type BuildExportInput = ExportJobInput;

export type BuildExportResult = { status: "SKIPPED" } | { status: "READY" } | { status: "FAILED"; failureCode: string };

/** Checked in the workflow body, before any step, so an invalid id never reaches a database write. */
function assertIds(input: BuildExportInput): void {
  for (const value of [input.workspaceId, input.subjectId, input.exportId]) {
    if (!UUID_RE.test(value)) throw new FatalError("invalid_id");
  }
}

/**
 * REQUESTED or BUILDING to BUILDING, or the finished state. A repeated run finds the export already READY, FAILED or
 * claimed by an earlier attempt, and returns that instead of building again.
 */
async function claimBuild(input: BuildExportInput): Promise<ExportClaimOutcome> {
  "use step";
  return claimExportForBuild(input);
}

/**
 * Builds and stores the archive. Build problems come back as FAILED with a fixed code and are not thrown, so the step
 * does not retry a build that cannot succeed. Storage errors are also recorded as FAILED; the requester starts again.
 */
async function buildArchive(input: BuildExportInput): Promise<BuildExportResult> {
  "use step";
  const outcome = await buildSubjectExportArchive(input);
  console.info("export.build", outcome.status === "READY" ? "ready" : outcome.failureCode);
  if (outcome.status === "READY") return { status: "READY" };
  return { status: "FAILED", failureCode: outcome.failureCode };
}

/** Last resort when the claim or the build throws unexpectedly: the export must not stay BUILDING. */
async function failBuild(input: BuildExportInput): Promise<void> {
  "use step";
  await markExportFailed(input, "build_failed");
  console.info("export.build", "failed_unexpectedly");
}

/**
 * Durable subject export (F08). One export per run. Object keys are scoped to the workspace and subject, and the
 * archive expires after EXPORT_RETENTION_DAYS (a sweep that deletes expired objects is a follow-up).
 */
export async function buildSubjectExport(input: BuildExportInput): Promise<BuildExportResult> {
  "use workflow";
  console.info("export.start");
  assertIds(input);
  try {
    const claim = await claimBuild(input);
    if (claim.status === "SKIPPED") return { status: "SKIPPED" };
    if (claim.status === "READY") return { status: "READY" };
    if (claim.status === "FAILED") return { status: "FAILED", failureCode: claim.failureCode };
    return await buildArchive(input);
  } catch {
    await failBuild(input);
    return { status: "FAILED", failureCode: "build_failed" };
  }
}
