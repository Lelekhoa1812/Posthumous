import { transitionSubject } from "@posthumous/services";
import { handle, idempotencyKey, json } from "@/lib/api";

export const maxDuration = 30;

/**
 * Freezes a memorial through the existing lifecycle service. Step-up, ABAC and the database trigger
 * (policy epoch bump, session suspension) all apply; this route adds no bypass.
 */
export async function POST(request: Request, ctx: { params: Promise<{ subjectId: string }> }) {
  const { subjectId } = await ctx.params;
  return handle(request, async (actor) =>
    json(await transitionSubject(actor, { subjectId, event: "freeze" }, { idempotencyKey: idempotencyKey(request) })),
  );
}
