import { approvePersona } from "@posthumous/services";
import { handle, idempotencyKey, json } from "@/lib/api";

export const maxDuration = 30;

/** Approves one draft persona. Step-up, the access rule and the eligibility gate all live in the service. */
export async function POST(request: Request, ctx: { params: Promise<{ subjectId: string; versionId: string }> }) {
  const { subjectId, versionId } = await ctx.params;
  return handle(request, async (actor) =>
    json(await approvePersona(actor, { subjectId, versionId }, { idempotencyKey: idempotencyKey(request) })),
  );
}
