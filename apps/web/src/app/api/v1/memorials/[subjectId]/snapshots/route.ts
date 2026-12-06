import { buildStorySnapshot } from "@posthumous/services";
import { handle, json } from "@/lib/api";
import { enforceRateLimit } from "@/lib/rate-limit";

export const maxDuration = 60;

export async function POST(request: Request, ctx: { params: Promise<{ subjectId: string }> }) {
  const { subjectId } = await ctx.params;
  return handle(request, async (actor) => {
    const limited = await enforceRateLimit({
      key: `stories:snapshots:${actor.accountId}`,
      limit: 15,
      windowSec: 60,
    });
    if (limited) return limited;
    return json(await buildStorySnapshot(actor, subjectId));
  });
}
