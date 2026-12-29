import { OpenDisputeRequestSchema } from "@posthumous/contracts";
import { openDisputeCase } from "@posthumous/services";
import { handle, idempotencyKey, json, readJson } from "@/lib/api";

/** Owner, subject or executor opens a DISPUTE case. The case does not freeze by itself; a freeze is a separate, step-up-checked call. */
export async function POST(request: Request, ctx: { params: Promise<{ subjectId: string }> }) {
  const { subjectId } = await ctx.params;
  return handle(request, async (actor) => {
    const body = OpenDisputeRequestSchema.parse({ ...((await readJson(request)) as object), subjectId });
    return json(await openDisputeCase(actor, body, { idempotencyKey: idempotencyKey(request) }), 201);
  });
}
