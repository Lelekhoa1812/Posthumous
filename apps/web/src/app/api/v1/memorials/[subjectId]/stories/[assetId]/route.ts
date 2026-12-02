import { readStoryCard } from "@posthumous/services";
import { handle, json } from "@/lib/api";

export async function GET(request: Request, ctx: { params: Promise<{ subjectId: string; assetId: string }> }) {
  const { subjectId, assetId } = await ctx.params;
  return handle(request, async (actor) => json(await readStoryCard(actor, subjectId, assetId)));
}
