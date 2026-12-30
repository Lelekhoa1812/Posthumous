import { previewPersona } from "@posthumous/services";
import { handle, json } from "@/lib/api";
import { enforceRateLimit } from "@/lib/rate-limit";

export const maxDuration = 60;

/** Compares a persona with the passages it came from. It may call a model, so it is rate limited. */
export async function POST(request: Request, ctx: { params: Promise<{ subjectId: string; versionId: string }> }) {
  const { subjectId, versionId } = await ctx.params;
  return handle(request, async (actor) => {
    const limited = await enforceRateLimit({ key: `persona:preview:${actor.accountId}`, limit: 10, windowSec: 600 });
    if (limited) return limited;
    return json(await previewPersona(actor, { subjectId, versionId }));
  });
}
