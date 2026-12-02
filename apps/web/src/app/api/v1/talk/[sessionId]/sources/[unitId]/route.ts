import { readTalkSource } from "@posthumous/services";
import { handle, json } from "@/lib/api";

export async function GET(request: Request, ctx: RouteContext<"/api/v1/talk/[sessionId]/sources/[unitId]">) {
  const { sessionId, unitId } = await ctx.params;
  const locale = new URL(request.url).searchParams.get("locale") === "vi" ? "vi" : "en";
  return handle(request, async (actor) => json(await readTalkSource(actor, sessionId, unitId, locale)));
}
