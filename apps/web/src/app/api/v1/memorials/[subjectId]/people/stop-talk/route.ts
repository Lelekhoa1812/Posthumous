import { stopTalk } from "@posthumous/services";
import { StopTalkRequestSchema } from "@posthumous/contracts";
import { handle, idempotencyKey, json, readJson } from "@/lib/api";

export async function POST(request: Request, ctx: RouteContext<"/api/v1/memorials/[subjectId]/people/stop-talk">) {
  const { subjectId } = await ctx.params;
  return handle(request, async (actor) => {
    const raw = (await readJson(request)) as { membershipId?: unknown };
    const body = StopTalkRequestSchema.parse({ membershipId: raw.membershipId, subjectId });
    return json(await stopTalk(actor, body, { idempotencyKey: idempotencyKey(request) }));
  });
}