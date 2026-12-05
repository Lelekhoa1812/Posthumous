import { FatalError } from "workflow";
import { runErasureDag, type ErasureDagResult } from "@posthumous/services";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Checked in the workflow body before any step runs so a malformed id never reaches a worker transaction. */
function assertRequestId(erasureRequestId: string): void {
  if (!UUID_RE.test(erasureRequestId)) throw new FatalError("invalid_id");
}

/**
 * Executes the ordered subject-erasure DAG (`voice_replicas` -> `storage_objects` -> `postgres_records` ->
 * `deletion_ledger`). Fail-closed errors are recorded in the database by `runErasureDag` and returned as
 * `{ status: "FAILED" }` rather than thrown so partial states are never silently finalised.
 */
async function executeErasureDagStep(erasureRequestId: string): Promise<ErasureDagResult> {
  "use step";
  const result = await runErasureDag(erasureRequestId);
  if (result.status === "COMPLETED") {
    console.info("erasure.dag", "completed", result.deletedObjects, result.deletedReplicas);
  } else if (result.status === "FAILED") {
    console.info("erasure.dag", "failed", result.failedStage, result.errorCode);
  } else {
    console.info("erasure.dag", "skipped");
  }
  return result;
}

/**
 * Durable subject erasure workflow (Wave 4D / B08). One erasure request per run.
 * Logs carry status codes and counts only — zero subject content, prompts, transcripts, or keys (Invariant 7).
 */
export async function runErasureWorkflow(erasureRequestId: string): Promise<ErasureDagResult> {
  "use workflow";
  console.info("erasure.start");
  assertRequestId(erasureRequestId);
  return executeErasureDagStep(erasureRequestId);
}
