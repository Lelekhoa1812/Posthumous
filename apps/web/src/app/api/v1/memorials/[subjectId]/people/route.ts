import { listPeople } from "@posthumous/services";
import { handle, json } from "@/lib/api";

export async function GET(_request: Request, ctx: RouteContext<"/api/v1/memorials/[subjectId]/people">) {
  const { subjectId } = await ctx.params;
  return handle(_request, async (actor) => json(await listPeople(actor, { subjectId })));
}