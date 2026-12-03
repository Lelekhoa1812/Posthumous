import type { RecordHeirAttestationRequest } from "@posthumous/contracts/voice";
import { recordHeirAttestation } from "@posthumous/services";
import { handle, idempotencyKey, json, readJson } from "@/lib/api";

export async function POST(request: Request, ctx: RouteContext<"/api/v1/memorials/[subjectId]/voice/heir">) {
  const { subjectId } = await ctx.params;
  return handle(request, async (actor) => {
    const body = (await readJson(request)) as Omit<RecordHeirAttestationRequest, "subjectId">;
    return json(await recordHeirAttestation(actor, { ...body, subjectId }, { idempotencyKey: idempotencyKey(request) }));
  });
}
