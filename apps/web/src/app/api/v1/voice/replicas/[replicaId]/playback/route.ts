import { PreviewEndedRequestSchema } from "@posthumous/contracts";
import { recordPreviewEnded } from "@posthumous/services";
import { handle, idempotencyKey, json, readJson } from "@/lib/api";

/** The keeper played one fixed line to the end. The server checks the playback token and the line id. */
export async function POST(request: Request, ctx: RouteContext<"/api/v1/voice/replicas/[replicaId]/playback">) {
  const { replicaId } = await ctx.params;
  return handle(request, async (actor) => {
    const raw = await readJson(request);
    const extra = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
    const body = PreviewEndedRequestSchema.parse({ ...extra, replicaId });
    return json(await recordPreviewEnded(actor, body, { idempotencyKey: idempotencyKey(request) }));
  });
}
