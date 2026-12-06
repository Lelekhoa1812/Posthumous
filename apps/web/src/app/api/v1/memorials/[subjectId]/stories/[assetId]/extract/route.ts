import { extractStory } from "@posthumous/services";
import { handle, json } from "@/lib/api";
import { enforceRateLimit } from "@/lib/rate-limit";

export const maxDuration = 60;

/** Runs the extract_claims job that addStory queued. No cron drains that job. */
export async function POST(request: Request, ctx: { params: Promise<{ subjectId: string; assetId: string }> }) {
  const { subjectId, assetId } = await ctx.params;
  return handle(request, async (actor) => {
    const limited = await enforceRateLimit({
      key: `stories:extract:${actor.accountId}`,
      limit: 15,
      windowSec: 60,
    });
    if (limited) return limited;
    return json(await extractStory(actor, subjectId, assetId));
  });
}
