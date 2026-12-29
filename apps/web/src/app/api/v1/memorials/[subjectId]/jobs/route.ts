import { listMemorialJobs } from "@posthumous/services";
import { handle, json } from "@/lib/api";

/** Job metadata for one memorial: id, type, state, attempts, timestamps, error code. No payloads. Stewards only. */
export async function GET(request: Request, ctx: { params: Promise<{ subjectId: string }> }) {
  const { subjectId } = await ctx.params;
  return handle(request, async (actor) => {
    const limit = new URL(request.url).searchParams.get("limit");
    return json(await listMemorialJobs(actor, { subjectId, ...(limit ? { limit: Number(limit) } : {}) }));
  });
}
