import { buildPersonaDraft } from "@posthumous/services";
import { handle, idempotencyKey, json } from "@/lib/api";

export const maxDuration = 60;

/** Builds a draft persona from today's approved passages. It changes nothing until it is approved. */
export async function POST(request: Request, ctx: { params: Promise<{ subjectId: string }> }) {
  const { subjectId } = await ctx.params;
  return handle(request, async (actor) =>
    json(await buildPersonaDraft(actor, { subjectId }, { idempotencyKey: idempotencyKey(request) })),
  );
}
