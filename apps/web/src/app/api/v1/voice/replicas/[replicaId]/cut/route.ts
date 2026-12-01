import { acceptVoiceCut, getVoiceCutPlayback } from "@posthumous/services";
import { handle, idempotencyKey, json } from "@/lib/api";

/** A short-lived link to the person's own clean minute. The body names it as an original recording. */
export async function GET(request: Request, ctx: RouteContext<"/api/v1/voice/replicas/[replicaId]/cut">) {
  const { replicaId } = await ctx.params;
  return handle(request, async (actor) => json(await getVoiceCutPlayback(actor, { replicaId })));
}

/** The keeper accepts the clean minute. */
export async function POST(request: Request, ctx: RouteContext<"/api/v1/voice/replicas/[replicaId]/cut">) {
  const { replicaId } = await ctx.params;
  return handle(request, async (actor) =>
    json(await acceptVoiceCut(actor, { replicaId }, { idempotencyKey: idempotencyKey(request) })),
  );
}
