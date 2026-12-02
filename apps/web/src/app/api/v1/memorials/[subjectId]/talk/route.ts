import { openTalk } from "@posthumous/services";
import { handle, json, readJson } from "@/lib/api";

export async function POST(request: Request, ctx: RouteContext<"/api/v1/memorials/[subjectId]/talk">) {
  const { subjectId } = await ctx.params;
  return handle(request, async (actor) => json(await openTalk(actor, subjectId, await readJson(request))));
}
