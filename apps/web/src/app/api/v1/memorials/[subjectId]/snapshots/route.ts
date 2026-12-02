import { buildStorySnapshot } from "@posthumous/services";
import { handle, json } from "@/lib/api";

export const maxDuration = 60;

export async function POST(request: Request, ctx: { params: Promise<{ subjectId: string }> }) {
  const { subjectId } = await ctx.params;
  return handle(request, async (actor) => json(await buildStorySnapshot(actor, subjectId)));
}
