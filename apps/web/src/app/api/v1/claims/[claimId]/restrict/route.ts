import { RestrictClaimRequestSchema } from "@posthumous/contracts";
import { hideStoryClaim } from "@posthumous/services";
import { handle, idempotencyKey, json, readJson } from "@/lib/api";

export async function POST(request: Request, ctx: { params: Promise<{ claimId: string }> }) {
  const { claimId } = await ctx.params;
  return handle(request, async (actor) => {
    const body = RestrictClaimRequestSchema.parse(await readJson(request));
    return json(await hideStoryClaim(actor, claimId, body, { idempotencyKey: idempotencyKey(request) }));
  });
}
