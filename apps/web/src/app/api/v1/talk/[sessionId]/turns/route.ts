import { TalkTurnRequestSchema } from "@posthumous/contracts";
import { encodeHeartbeat, encodeSse, TALK_HEARTBEAT_MS, runTalkTurn, talkErrorCode } from "@posthumous/services";
import { Unauthenticated, apiActor, problem } from "@/lib/api";

/**
 * Today's answer plan is about 15s at p95.
 * A repair pass and one slow provider leg still fit inside 60s, so the commit is not cut off.
 */
export const maxDuration = 60;

export async function POST(request: Request, ctx: RouteContext<"/api/v1/talk/[sessionId]/turns">) {
  const { sessionId } = await ctx.params;
  let actor;
  try {
    actor = await apiActor(request);
  } catch (err) {
    if (err instanceof Unauthenticated) return problem(401, "unauthenticated");
    return problem(500, "internal_error");
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return problem(400, "invalid_request");
  }
  const parsed = TalkTurnRequestSchema.safeParse(body);
  if (!parsed.success) return problem(400, "invalid_request");

  const encoder = new TextEncoder();
  let closed = false;
  const stream = new ReadableStream({
    async start(controller) {
      const send = (chunk: string) => {
        if (closed) return;
        controller.enqueue(encoder.encode(chunk));
      };
      const beat = setInterval(() => send(encodeHeartbeat()), TALK_HEARTBEAT_MS);
      send(encodeSse("accepted", { requestId: parsed.data.requestId }));
      send(encodeSse("processing", { requestId: parsed.data.requestId }));
      try {
        const view = await runTalkTurn(actor, sessionId, parsed.data, { signal: request.signal });
        send(encodeSse("answer", view));
        send(encodeSse("done", { requestId: parsed.data.requestId }));
      } catch (err) {
        send(encodeSse("error", { code: talkErrorCode(err) }));
      } finally {
        clearInterval(beat);
        closed = true;
        try {
          controller.close();
        } catch {
          /* the client already left */
        }
      }
    },
    cancel() {
      closed = true;
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      "x-accel-buffering": "no",
    },
  });
}
