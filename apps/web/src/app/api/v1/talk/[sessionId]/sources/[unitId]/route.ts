import { readTalkSource } from "@posthumous/services";
import { handle, json } from "@/lib/api";

/** The cited span is two offsets into the unit's text. The service checks them against that text. */
export async function GET(request: Request, ctx: RouteContext<"/api/v1/talk/[sessionId]/sources/[unitId]">) {
  const { sessionId, unitId } = await ctx.params;
  const params = new URL(request.url).searchParams;
  const locale = params.get("locale") === "vi" ? "vi" : "en";
  const charStart = Number(params.get("start"));
  const charEnd = Number(params.get("end"));
  const full = params.get("full") === "1";
  return handle(request, async (actor) => json(await readTalkSource(actor, sessionId, unitId, { charStart, charEnd }, locale, { full })));
}
