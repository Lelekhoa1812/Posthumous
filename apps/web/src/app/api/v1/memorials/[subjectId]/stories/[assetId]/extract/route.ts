import { extractStory } from "@posthumous/services";
import { handle, json } from "@/lib/api";

export const maxDuration = 60;

/** Runs the extract_claims job that addStory queued. No cron drains that job. */
export async function POST(request: Request, ctx: { params: Promise<{ subjectId: string; assetId: string }> }) {
  const { subjectId, assetId } = await ctx.params;
  return handle(request, async (actor) => json(await extractStory(actor, subjectId, assetId)));
}
