import { ServiceError, speakTalkLine } from "@posthumous/services";
import { handle, problem } from "@/lib/api";
import { NextResponse } from "next/server";

/** One line's synthesis is a few seconds of Fish audio per sentence chunk. Sixty seconds leaves room for a slow provider leg. */
export const maxDuration = 60;

/**
 * Audio for one SPEAK line of a committed talk turn. The text is taken from the stored speech plan, never from the URL.
 * Every response is private and uncached, and is marked as AI voice.
 */
export async function GET(
  request: Request,
  ctx: RouteContext<"/api/v1/talk/[sessionId]/turns/[turnId]/lines/[lineIndex]/audio">,
) {
  const { sessionId, turnId, lineIndex } = await ctx.params;
  return handle(request, async (actor) => {
    try {
      // `?segment=n` returns one sentence group so the first can play while the next is synthesised.
      const raw = new URL(request.url).searchParams.get("segment");
      const segment = raw === null ? undefined : /^\d{1,2}$/.test(raw) ? Number(raw) : Number.NaN;
      const audio = await speakTalkLine(actor, { sessionId, turnId, lineIndex: Number(lineIndex), ...(segment === undefined ? {} : { segment }) });
      return new NextResponse(audio.bytes as BodyInit, {
        status: 200,
        headers: {
          "content-type": audio.mime,
          "cache-control": "private, no-store",
          "x-ai-voice": "1",
          ...audio.headers,
          "x-segment-count": String(audio.segmentCount),
          "x-gap-after-ms": String(audio.gapAfterMs),
        },
      });
    } catch (err) {
      if (err instanceof ServiceError && err.message === "voice_quota_exceeded") return problem(429, "voice_quota_exceeded");
      throw err;
    }
  });
}
