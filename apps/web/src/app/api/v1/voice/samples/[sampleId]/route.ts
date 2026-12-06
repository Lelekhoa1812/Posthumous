import { SetSubjectSpeakerRequestSchema } from "@posthumous/contracts";
import { deleteVoiceSample, setSubjectSpeaker } from "@posthumous/services";
import { handle, idempotencyKey, json, readJson } from "@/lib/api";

export async function DELETE(request: Request, ctx: RouteContext<"/api/v1/voice/samples/[sampleId]">) {
  const { sampleId } = await ctx.params;
  return handle(request, async (actor) =>
    json(await deleteVoiceSample(actor, { sampleId }, { idempotencyKey: idempotencyKey(request) })),
  );
}

export async function PATCH(request: Request, ctx: RouteContext<"/api/v1/voice/samples/[sampleId]">) {
  const { sampleId } = await ctx.params;
  return handle(request, async (actor) => {
    const body = SetSubjectSpeakerRequestSchema.parse(await readJson(request));
    return json(await setSubjectSpeaker(actor, { sampleId, speaker: body.speaker }));
  });
}
