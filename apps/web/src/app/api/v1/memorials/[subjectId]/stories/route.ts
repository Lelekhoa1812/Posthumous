import { getStoryDesk, submitStory } from "@posthumous/services";
import { AddStoryRequestSchema } from "@posthumous/contracts";
import { handle, idempotencyKey, json, readJson } from "@/lib/api";

export async function GET(request: Request, ctx: { params: Promise<{ subjectId: string }> }) {
  const { subjectId } = await ctx.params;
  return handle(request, async (actor) => json(await getStoryDesk(actor, subjectId)));
}

export async function POST(request: Request, ctx: { params: Promise<{ subjectId: string }> }) {
  const { subjectId } = await ctx.params;
  return handle(request, async (actor) => {
    const body = AddStoryRequestSchema.parse(await readJson(request));
    return json(await submitStory(actor, subjectId, body, { idempotencyKey: idempotencyKey(request) }), 201);
  });
}
