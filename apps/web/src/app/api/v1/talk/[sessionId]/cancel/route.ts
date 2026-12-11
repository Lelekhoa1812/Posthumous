import { cancelTalkTurn } from "@posthumous/services";
import { handle, json, readJson } from "@/lib/api";

/** Body `{ requestId }` cancels only that question (CX-04). An empty body keeps the older cancel-the-newest behaviour. */
export async function POST(request: Request, ctx: RouteContext<"/api/v1/talk/[sessionId]/cancel">) {
  const { sessionId } = await ctx.params;
  return handle(request, async (actor) => {
    const hasBody = (request.headers.get("content-type") ?? "").includes("application/json");
    const body = hasBody ? await readJson(request) : undefined;
    return json(await cancelTalkTurn(actor, sessionId, body));
  });
}
