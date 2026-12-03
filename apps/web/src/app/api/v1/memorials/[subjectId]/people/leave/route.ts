import { leaveMemorial } from "@posthumous/services";
import { handle, idempotencyKey, json } from "@/lib/api";

/** The signed-in person leaves this memorial (mission X5). Stewards get 409 steward_cannot_leave. */
export async function POST(request: Request, ctx: RouteContext<"/api/v1/memorials/[subjectId]/people/leave">) {
  const { subjectId } = await ctx.params;
  return handle(request, async (actor) => json(await leaveMemorial(actor, { subjectId }, { idempotencyKey: idempotencyKey(request) })));
}
