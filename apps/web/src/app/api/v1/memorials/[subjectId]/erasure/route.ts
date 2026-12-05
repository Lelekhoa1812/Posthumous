import { ServiceError, listSubjectErasures, requestSubjectErasure } from "@posthumous/services";
import { start } from "workflow/api";
import { runErasureWorkflow } from "../../../../../../../workflows/run-erasure";
import { handle, idempotencyKey, json, problem } from "@/lib/api";

export const maxDuration = 30;

/**
 * The erasure request body is optional. An empty body starts a whole-subject erasure with no reason note.
 * Unknown keys are refused so callers cannot inject internal fields.
 */
function parseErasureRequestBody(text: string): { reason?: string } {
  if (text.trim() === "") return {};
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new ServiceError("invalid", "invalid_json");
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new ServiceError("invalid", "invalid_request");
  }
  const keys = Object.keys(body);
  if (keys.some((key) => key !== "reason")) {
    throw new ServiceError("invalid", "invalid_request");
  }
  const reason = (body as { reason?: unknown }).reason;
  if (reason === undefined) return {};
  if (typeof reason !== "string") throw new ServiceError("invalid", "invalid_request");
  return { reason };
}

/** Lists erasure requests and DAG task progress for one subject. Re-checks ABAC read_deletion_status. */
export async function GET(request: Request, ctx: { params: Promise<{ subjectId: string }> }) {
  const { subjectId } = await ctx.params;
  return handle(request, async (actor) => json({ erasures: await listSubjectErasures(actor, subjectId) }));
}

/**
 * Requests permanent erasure of a subject and starts the durable erasure DAG workflow.
 * Requires a fresh email step-up grant and ABAC erase authorisation; returns 202 while the DAG runs.
 */
export async function POST(request: Request, ctx: { params: Promise<{ subjectId: string }> }) {
  const { subjectId } = await ctx.params;
  return handle(request, async (actor) => {
    const body = parseErasureRequestBody(await request.text());
    const created = await requestSubjectErasure(
      actor,
      { subjectId, ...(body.reason !== undefined ? { reason: body.reason } : {}) },
      { idempotencyKey: idempotencyKey(request) },
    );
    try {
      await start(runErasureWorkflow, [created.erasureRequestId]);
    } catch {
      console.info("erasure", "start_failed");
      return problem(503, "erasure_start_failed");
    }
    return json(created, 202);
  });
}
