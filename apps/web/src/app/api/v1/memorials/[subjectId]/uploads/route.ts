import { createUpload } from "@posthumous/services";
import { handle, idempotencyKey, json, readJson } from "@/lib/api";

/** Opens a resumable upload into quarantine. Returns the upload id and the part size the client must use. */
export async function POST(request: Request, ctx: { params: Promise<{ subjectId: string }> }) {
  const { subjectId } = await ctx.params;
  return handle(request, async (actor) => {
    const body = await readJson(request);
    return json(await createUpload(actor, subjectId, body, { idempotencyKey: idempotencyKey(request) }), 201);
  });
}
