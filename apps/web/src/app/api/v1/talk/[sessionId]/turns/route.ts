import { TalkTurnRequestSchema } from "@posthumous/contracts";
import { ServiceError, admitTalkTurn, encodeHeartbeat, encodeSse, TALK_HEARTBEAT_MS, runTalkTurn, talkErrorCode } from "@posthumous/services";
import { Unauthenticated, apiActor, checkSameOrigin, problem, readCapped } from "@/lib/api";

/** enforceTurnRate counts turns in a fixed one-minute window, so a minute is the longest wait. */
const TURN_WINDOW_SEC = 60;

/**
 * Turn route budget. The measured answer plan p95 is 1.66 to 2.20 s (BUILD_STATE, plan stage).
 * Repair, entailment and one slow provider leg still fit inside 60s, so the commit is not cut off.
 */
export const maxDuration = 60;
const MAX_TURN_BODY_BYTES = 32 * 1024;

export async function POST(request: Request, ctx: RouteContext<"/api/v1/talk/[sessionId]/turns">) {
  const originBlocked = checkSameOrigin(request);
  if (originBlocked) return originBlocked;
  const { sessionId } = await ctx.params;
  let actor;
  try {
    actor = await apiActor(request);
  } catch (err) {
    if (err instanceof Unauthenticated) return problem(401, "unauthenticated");
    return problem(500, "internal_error");
  }
  const rawBody = await readCapped(request, MAX_TURN_BODY_BYTES);
  if (rawBody === null) return problem(413, "payload_too_large");
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder().decode(rawBody));
  } catch {
    return problem(400, "invalid_request");
  }
  const parsed = TalkTurnRequestSchema.safeParse(body);
  if (!parsed.success) return problem(400, "invalid_request");

  // Admission runs before the stream opens, so a limited viewer gets a plain 429 and no pipeline work.
  // It also loads the turn preflight in the same transaction so runTalkTurn skips redundant database reads.
  let preflight: Awaited<ReturnType<typeof admitTalkTurn>> | undefined;
  let admissionFailure: { error: unknown } | null = null;
  try {
    preflight = await admitTalkTurn(actor, sessionId, {
      requestId: parsed.data.requestId,
      heard: parsed.data.heard,
    });
  } catch (err) {
    if (err instanceof ServiceError && err.message === "rate_limited") return problem(429, "rate_limited", TURN_WINDOW_SEC);
    // Any other admission failure is reported by the stream below with its stable code.
    admissionFailure = { error: err };
  }

  const encoder = new TextEncoder();
  let closed = false;
  let beat: ReturnType<typeof setInterval> | null = null;
  const stopHeartbeat = () => {
    if (beat !== null) {
      clearInterval(beat);
      beat = null;
    }
  };
  const stream = new ReadableStream({
    async start(controller) {
      const send = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          closed = true;
          stopHeartbeat();
        }
      };
      beat = setInterval(() => send(encodeHeartbeat()), TALK_HEARTBEAT_MS);
      send(encodeSse("accepted", { requestId: parsed.data.requestId }));
      send(encodeSse("processing", { requestId: parsed.data.requestId }));
      try {
        if (admissionFailure) throw admissionFailure.error;
        const view = await runTalkTurn(actor, sessionId, parsed.data, {
          signal: request.signal,
          preflight,
          onEvent: (event) => {
            if (event.type === "line") {
              send(encodeSse("line", { turnId: event.turnId, index: event.index, line: event.line }));
            }
          },
        });
        send(encodeSse("answer", view));
        send(encodeSse("done", { requestId: parsed.data.requestId }));
      } catch (err) {
        send(encodeSse("error", { code: talkErrorCode(err) }));
      } finally {
        stopHeartbeat();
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
      stopHeartbeat();
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "private, no-store, no-transform",
      "x-accel-buffering": "no",
    },
  });
}
