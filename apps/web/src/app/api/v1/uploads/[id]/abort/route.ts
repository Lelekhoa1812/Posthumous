import { abortUpload } from "@posthumous/services";
import { handle, idempotencyKey, json } from "@/lib/api";

/** Stops an open upload, releases its multipart session and marks the asset FAILED. */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return handle(request, async (actor) => json(await abortUpload(actor, id, { idempotencyKey: idempotencyKey(request) })));
}
