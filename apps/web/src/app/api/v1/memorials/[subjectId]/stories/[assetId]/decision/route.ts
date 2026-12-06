import { StoryReviewRequestSchema } from "@posthumous/contracts";
import { submitStoryReview } from "@posthumous/services";
import { handle, idempotencyKey, json, readJson } from "@/lib/api";

export async function POST(request: Request, ctx: { params: Promise<{ subjectId: string; assetId: string }> }) {
  const { subjectId, assetId } = await ctx.params;
  return handle(request, async (actor) => {
    const body = StoryReviewRequestSchema.parse(await readJson(request));
    return json(await submitStoryReview(actor, subjectId, assetId, body, { idempotencyKey: idempotencyKey(request) }));
  });
}
