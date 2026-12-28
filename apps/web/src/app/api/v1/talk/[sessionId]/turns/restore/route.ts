import { restoreTalkSession } from "@posthumous/services";
import { handle, json } from "@/lib/api";

/** Committed turns of this session, and whether the session can still be restored. */
export async function GET(request: Request, ctx: RouteContext<"/api/v1/talk/[sessionId]/turns/restore">) {
  const { sessionId } = await ctx.params;
  return handle(request, async (actor) => json(await restoreTalkSession(actor, sessionId)));
}
