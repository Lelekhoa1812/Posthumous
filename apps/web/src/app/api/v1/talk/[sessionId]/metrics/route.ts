import { withActor } from "@posthumous/db";
import { z } from "zod";
import { handle, json, problem, readJson } from "@/lib/api";
import { enforceRateLimit } from "@/lib/rate-limit";
import { TalkMetricsPayloadSchema } from "@/lib/talk/metrics-payload";

const SessionIdSchema = z.string().uuid();

/**
 * Strictly metadata-only voice-loop telemetry intake for a talk session.
 *
 * Invariant 1: session ownership is verified under `withActor` (RLS enforced, never `withOwner`).
 * Invariant 7: `TalkMetricsPayloadSchema` is a recursive `z.strictObject` that accepts only bounded
 * non-negative numbers (or `null`) and the closed `locale` enum. Any extra key, transcript, prompt,
 * audio payload or non-finite number is rejected with 400 before any database query or log emission.
 * `json()` sets `cache-control: no-store`.
 */
export async function POST(
  request: Request,
  ctx: { params: Promise<{ sessionId: string }> },
) {
  const { sessionId } = await ctx.params;
  return handle(request, async (actor) => {
    const limited = await enforceRateLimit({
      key: `talk:metrics:${actor.accountId}`,
      limit: 60,
      windowSec: 60,
    });
    if (limited) return limited;
    const id = SessionIdSchema.parse(sessionId);
    const body = await readJson(request);
    const validated = TalkMetricsPayloadSchema.parse(body);

    const owned = await withActor(actor, async (tx) => {
      const session = await tx
        .selectFrom("sessions")
        .select("id")
        .where("id", "=", id)
        .where("viewer_id", "=", actor.accountId)
        .executeTakeFirst();
      return Boolean(session);
    });

    if (!owned) {
      return problem(404, "session_not_found");
    }

    console.info("talk.metrics", JSON.stringify({ sessionId: id, ...validated }));
    return json({ ok: true }, 200);
  });
}
