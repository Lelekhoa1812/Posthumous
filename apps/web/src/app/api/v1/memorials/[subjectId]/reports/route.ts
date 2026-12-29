import { FileReportRequestSchema, ReportStateSchema } from "@posthumous/contracts";
import { fileReport, listReports } from "@posthumous/services";
import { handle, idempotencyKey, json, readJson } from "@/lib/api";

/** Any active member of the memorial, viewers included, may file a concern. Body is category plus optional short note. */
export async function POST(request: Request, ctx: { params: Promise<{ subjectId: string }> }) {
  const { subjectId } = await ctx.params;
  return handle(request, async (actor) => {
    const body = FileReportRequestSchema.parse({ ...((await readJson(request)) as object), subjectId });
    return json(await fileReport(actor, body, { idempotencyKey: idempotencyKey(request) }), 201);
  });
}

/** Stewards list reports for the memorial, optionally by state. Others get 403. */
export async function GET(request: Request, ctx: { params: Promise<{ subjectId: string }> }) {
  const { subjectId } = await ctx.params;
  return handle(request, async (actor) => {
    const url = new URL(request.url);
    const state = url.searchParams.get("state");
    const limit = url.searchParams.get("limit");
    return json(
      await listReports(actor, {
        subjectId,
        ...(state ? { state: ReportStateSchema.parse(state) } : {}),
        ...(limit ? { limit: Number(limit) } : {}),
      }),
    );
  });
}
