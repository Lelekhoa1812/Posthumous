import { publishStorySnapshot } from "@posthumous/services";
import { handle, idempotencyKey, json } from "@/lib/api";

export async function POST(request: Request, ctx: { params: Promise<{ subjectId: string; snapshotId: string }> }) {
  const { subjectId, snapshotId } = await ctx.params;
  return handle(request, async (actor) =>
    json(await publishStorySnapshot(actor, subjectId, snapshotId, { idempotencyKey: idempotencyKey(request) })),
  );
}
