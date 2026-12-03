import type { RevokeHeirAttestationRequest } from "@posthumous/contracts/voice";
import { revokeHeirAttestation } from "@posthumous/services";
import { handle, idempotencyKey, json, readJson } from "@/lib/api";

export async function POST(request: Request, ctx: RouteContext<"/api/v1/memorials/[subjectId]/voice/heir/revoke">) {
  const { subjectId } = await ctx.params;
  return handle(request, async (actor) => {
    const body = (await readJson(request)) as Omit<RevokeHeirAttestationRequest, "subjectId">;
    return json(await revokeHeirAttestation(actor, { ...body, subjectId }, { idempotencyKey: idempotencyKey(request) }));
  });
}
