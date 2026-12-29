import { transitionSubject } from "@posthumous/services";
import { handle, idempotencyKey, json } from "@/lib/api";

export const maxDuration = 30;

/** Restores a frozen memorial through the existing lifecycle service, with the same step-up and ABAC rules as freeze. */
export async function POST(request: Request, ctx: { params: Promise<{ subjectId: string }> }) {
  const { subjectId } = await ctx.params;
  return handle(request, async (actor) =>
    json(await transitionSubject(actor, { subjectId, event: "restore" }, { idempotencyKey: idempotencyKey(request) })),
  );
}
