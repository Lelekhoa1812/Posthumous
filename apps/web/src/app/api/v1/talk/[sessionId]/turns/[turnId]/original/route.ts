import { readTalkOriginalClip } from "@posthumous/services";
import { NextResponse } from "next/server";
import { handle } from "@/lib/api";

export const maxDuration = 30;

/**
 * Original archive recording clip for an `ORIGINAL_PLAYBACK` committed talk turn (ADR 0007 Rule 1).
 *
 * Serves the subject's own archive recording — never synthetic voice — so ZERO `x-ai-*` or
 * `content-credentials` provenance headers may ever be emitted on this route.
 */
export async function GET(
  request: Request,
  ctx: { params: Promise<{ sessionId: string; turnId: string }> },
) {
  const { sessionId, turnId } = await ctx.params;
  return handle(request, async (actor) => {
    const clip = await readTalkOriginalClip(actor, { sessionId, turnId });
    return new NextResponse(clip.bytes as BodyInit, {
      status: 200,
      headers: {
        "content-type": clip.contentType,
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
      },
    });
  });
}
