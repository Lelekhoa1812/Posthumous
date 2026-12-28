import { restoreTalkTurns } from "@posthumous/services";
import { handle, json } from "@/lib/api";

/** Committed turns of this open session. A dropped stream can show a reply that was already stored. */
export async function GET(request: Request, ctx: RouteContext<"/api/v1/talk/[sessionId]/turns/restore">) {
  const { sessionId } = await ctx.params;
  return handle(request, async (actor) => json({ turns: await restoreTalkTurns(actor, sessionId) }));
}
