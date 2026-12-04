import { ServiceError, speakTalkCue } from "@posthumous/services";
import { handle, problem } from "@/lib/api";
import { NextResponse } from "next/server";

/** A cue is one short cached clip. Thirty seconds covers a cold synthesis on a slow provider leg. */
export const maxDuration = 30;

/**
 * Audio for one thinking cue from the fixed catalogue. The words are chosen by the server from `?locale=` and `?cue=`
 * positions; no text is accepted. Private, uncached by shared caches, and marked as AI voice.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/v1/talk/[sessionId]/cue">) {
  const { sessionId } = await ctx.params;
  return handle(request, async (actor) => {
    try {
      const url = new URL(request.url);
      const locale = url.searchParams.get("locale");
      const cue = url.searchParams.get("cue");
      if ((locale !== "en" && locale !== "vi") || cue === null || !/^\d$/.test(cue)) return problem(400, "invalid_cue_request");
      const audio = await speakTalkCue(actor, { sessionId, locale, cueIndex: Number(cue) });
      return new NextResponse(audio.bytes as BodyInit, {
        status: 200,
        headers: {
          "content-type": audio.mime,
          "cache-control": "private, no-store",
          "x-ai-voice": "1",
          ...audio.headers,
          "x-duration-ms": String(Math.round(audio.durationMs)),
        },
      });
    } catch (err) {
      if (err instanceof ServiceError && err.message === "voice_quota_exceeded") return problem(429, "voice_quota_exceeded");
      throw err;
    }
  });
}
