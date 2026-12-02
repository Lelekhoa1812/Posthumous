import { cancelTalkTurn } from "@posthumous/services";
import { handle, json } from "@/lib/api";

export async function POST(request: Request, ctx: RouteContext<"/api/v1/talk/[sessionId]/cancel">) {
  const { sessionId } = await ctx.params;
  return handle(request, async (actor) => json(await cancelTalkTurn(actor, sessionId)));
}
