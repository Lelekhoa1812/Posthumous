import { removeFromMemorial } from "@posthumous/services";
import { RemoveFromMemorialRequestSchema } from "@posthumous/contracts";
import { handle, idempotencyKey, json, readJson } from "@/lib/api";

export async function POST(request: Request, ctx: RouteContext<"/api/v1/memorials/[subjectId]/people/remove">) {
  const { subjectId } = await ctx.params;
  return handle(request, async (actor) => {
    const raw = (await readJson(request)) as { membershipId?: unknown };
    const body = RemoveFromMemorialRequestSchema.parse({ membershipId: raw.membershipId, subjectId });
    return json(await removeFromMemorial(actor, body, { idempotencyKey: idempotencyKey(request) }));
  });
}