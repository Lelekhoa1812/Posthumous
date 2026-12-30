import { decideUpload } from "@posthumous/services";
import { handle, idempotencyKey, json, readJson } from "@/lib/api";

export const maxDuration = 30;

/** A reviewer keeps or sets aside one uploaded file. */
export async function POST(request: Request, ctx: { params: Promise<{ subjectId: string; assetId: string }> }) {
  const { subjectId, assetId } = await ctx.params;
  return handle(request, async (actor) =>
    json(await decideUpload(actor, subjectId, assetId, await readJson(request), { idempotencyKey: idempotencyKey(request) })),
  );
}
