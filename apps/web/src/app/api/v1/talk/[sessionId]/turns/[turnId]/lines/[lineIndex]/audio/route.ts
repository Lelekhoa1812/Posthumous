import { ServiceError, speakTalkLine, streamTalkLinePcm } from "@posthumous/services";
import { waitUntil } from "@vercel/functions";
import { handle, problem } from "@/lib/api";
import { NextResponse } from "next/server";

/** One line's synthesis is a few seconds of Fish audio per sentence chunk. Sixty seconds leaves room for a slow provider leg. */
export const maxDuration = 60;

/**
 * Audio for one SPEAK line of a committed talk turn. The text is taken from the stored speech plan, never from the URL.
 * Every response is private and uncached, and is marked as AI voice.
 *
 * `?stream=pcm` (without `?segment=`) streams ALL breath-group chunks of the spoken line over ONE Fish Live WS
 * session in a single streaming RIFF/WAVE response carrying `LIST/INFO` AI provenance before byte 0 of audio,
 * loudness-normalised on the fly to -16 LUFS / <= -1.0 dBTP (unblocks T6 and preserves intra-line prosody).
 * `?segment=n` (with or without `?stream=pcm`) returns one sentence group for per-segment `<audio>` fallback and tests.
 */
export async function GET(
  request: Request,
  ctx: RouteContext<"/api/v1/talk/[sessionId]/turns/[turnId]/lines/[lineIndex]/audio">,
) {
  const { sessionId, turnId, lineIndex } = await ctx.params;
  return handle(request, async (actor) => {
    try {
      const searchParams = new URL(request.url).searchParams;
      const raw = searchParams.get("segment");
      const segment = raw === null ? undefined : /^\d{1,2}$/.test(raw) ? Number(raw) : Number.NaN;
      const streamMode = searchParams.get("stream");
      // A closed choice (slow, normal, fast); the request schema rejects anything else.
      const pace = searchParams.get("pace");
      const payload = {
        sessionId,
        turnId,
        lineIndex: Number(lineIndex),
        ...(segment === undefined ? {} : { segment }),
        ...(pace === null ? {} : { pace }),
      };

      if (streamMode === "pcm") {
        const streamed = await streamTalkLinePcm(actor, payload, { signal: request.signal });
        if (streamed.done) {
          // Keep the serverless invocation alive until post-stream cache write and quota overrun recording settle.
          waitUntil(streamed.done.catch(() => undefined));
        }
        return new NextResponse(streamed.stream as BodyInit, {
          status: 200,
          headers: {
            "content-type": streamed.mime,
            "cache-control": "private, no-store",
            "x-ai-voice": "1",
            "x-audio-stream": "pcm",
            ...streamed.headers,
            "x-segment-count": String(streamed.segmentCount),
            "x-gap-after-ms": String(streamed.gapAfterMs),
          },
        });
      }

      const audio = await speakTalkLine(actor, payload);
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
