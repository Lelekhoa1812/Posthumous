import { recordTurnFeedback } from "@posthumous/services";
import { z } from "zod";
import { handle, json, readJson } from "@/lib/api";
import { enforceRateLimit } from "@/lib/rate-limit";
import { TurnFeedbackPayloadSchema } from "@/lib/talk/feedback-payload";

const SessionIdSchema = z.string().uuid();

/**
 * A listener's rating of one answer: "this helped" or "this isn't right" with a reason from a closed list.
 *
 * Invariant 1: ownership is checked inside `withActor` by a database function, never `withOwner`.
 * Invariant 7: the payload is a strict closed schema (no free text), and nothing about the question or the answer is
 * logged here. An unknown session and an uncommitted turn both answer 404.
 */
export async function POST(request: Request, ctx: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await ctx.params;
  return handle(request, async (actor) => {
    const limited = await enforceRateLimit({ key: `talk:feedback:${actor.accountId}`, limit: 60, windowSec: 60 });
    if (limited) return limited;
    const id = SessionIdSchema.parse(sessionId);
    const body = TurnFeedbackPayloadSchema.parse(await readJson(request));
    await recordTurnFeedback(actor, {
      sessionId: id,
      requestId: body.requestId,
      rating: body.rating,
      ...(body.reason ? { reason: body.reason } : {}),
      ...(body.share ? { share: true } : {}),
    });
    return json({ ok: true });
  });
}
