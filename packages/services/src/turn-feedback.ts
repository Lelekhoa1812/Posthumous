import { sql, withActor } from "@posthumous/db";
import { ServiceError } from "./errors";
import type { ServiceActor } from "./types";

export type TurnFeedbackInput = {
  sessionId: string;
  requestId: string;
  rating: "HELPFUL" | "NOT_RIGHT";
  reason?: "WRONG_FACT" | "NOT_WHAT_I_ASKED" | "UPSETTING" | "OTHER";
  /** The listener was told the keeper will see this question and answer. Ignored for a helpful rating. */
  share?: boolean;
};

/**
 * Records the listener's rating of one answer they were given (Invariant 1: `withActor`). The row holds a rating and a
 * reason from a closed list and points at the turn; it never stores the question, the answer or any free text
 * (Invariant 7). The database function refuses a session that is not the caller's and a turn that is not committed;
 * both are "not found" so the caller cannot tell which.
 */
export async function recordTurnFeedback(actor: ServiceActor, input: TurnFeedbackInput): Promise<void> {
  const ok = await withActor(actor, async (tx) => {
    const res = await sql<{ ok: boolean }>`
      select app.record_turn_feedback(${input.sessionId}::uuid, ${input.requestId}::text, ${input.rating}::text, ${input.reason ?? null}::text, ${input.share === true}::boolean) as ok
    `.execute(tx);
    return res.rows[0]?.ok === true;
  });
  if (!ok) throw new ServiceError("not_found", "turn_not_found");
}
