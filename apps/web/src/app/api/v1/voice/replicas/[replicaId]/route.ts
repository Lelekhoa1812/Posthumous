import { deleteVoice } from "@posthumous/services";
import { handle, idempotencyKey, json } from "@/lib/api";

export const maxDuration = 60;

export async function DELETE(request: Request, ctx: RouteContext<"/api/v1/voice/replicas/[replicaId]">) {
  const { replicaId } = await ctx.params;
  return handle(request, async (actor) =>
    json(await deleteVoice(actor, { replicaId }, { idempotencyKey: idempotencyKey(request) })),
  );
}
