import { getMemorialUsageSummary } from "@posthumous/services";
import { handle, json } from "@/lib/api";

export const maxDuration = 30;

/** Metadata-only usage, archive readiness, and operations summary for keepers and owners. */
export async function GET(request: Request, ctx: { params: Promise<{ subjectId: string }> }) {
  const { subjectId } = await ctx.params;
  return handle(request, async (actor) => json(await getMemorialUsageSummary(actor, { subjectId })));
}
