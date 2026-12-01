import { getVoiceOverview } from "@posthumous/services";
import { handle, json } from "@/lib/api";

export async function GET(request: Request, ctx: RouteContext<"/api/v1/memorials/[subjectId]/voice">) {
  const { subjectId } = await ctx.params;
  return handle(request, async (actor) => json(await getVoiceOverview(actor, { subjectId })));
}
