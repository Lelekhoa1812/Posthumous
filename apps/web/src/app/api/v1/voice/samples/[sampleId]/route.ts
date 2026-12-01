import { deleteVoiceSample } from "@posthumous/services";
import { handle, json } from "@/lib/api";

export async function DELETE(request: Request, ctx: RouteContext<"/api/v1/voice/samples/[sampleId]">) {
  const { sampleId } = await ctx.params;
  return handle(request, async (actor) => json(await deleteVoiceSample(actor, { sampleId })));
}
