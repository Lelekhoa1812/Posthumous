import { openPosthumousMemorial } from "@posthumous/services";
import { handle, idempotencyKey, json, readJson } from "@/lib/api";

export async function POST(request: Request, ctx: RouteContext<"/api/v1/memorials/[subjectId]/open">) {
  const { subjectId } = await ctx.params;
  return handle(request, async (actor) => {
    const body = (await readJson(request)) as { termsVersion: "posthumous-terms-2026-12"; includeVoice: boolean };
    return json(
      await openPosthumousMemorial(
        actor,
        { subjectId, termsVersion: body.termsVersion, includeVoice: body.includeVoice },
        { idempotencyKey: idempotencyKey(request) },
      ),
    );
  });
}
