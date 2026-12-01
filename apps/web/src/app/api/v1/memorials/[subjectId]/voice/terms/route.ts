import { confirmVoiceTerms } from "@posthumous/services";
import { handle, idempotencyKey, json, readJson } from "@/lib/api";

export async function POST(request: Request, ctx: RouteContext<"/api/v1/memorials/[subjectId]/voice/terms">) {
  const { subjectId } = await ctx.params;
  return handle(request, async (actor) => {
    const body = (await readJson(request)) as { termsVersion: "voice-terms-2026-12" };
    return json(await confirmVoiceTerms(actor, { subjectId, termsVersion: body.termsVersion }, { idempotencyKey: idempotencyKey(request) }));
  });
}
