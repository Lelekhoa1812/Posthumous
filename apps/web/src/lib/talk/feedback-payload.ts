import { z } from "zod";

/**
 * What the listener may send about one answer. Closed lists only: no free text, no question, no answer (Invariant 7).
 * `strictObject` rejects any extra key, so a client cannot smuggle content in.
 */
export const TurnFeedbackPayloadSchema = z
  .strictObject({
    requestId: z.string().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/),
    rating: z.enum(["HELPFUL", "NOT_RIGHT"]),
    reason: z.enum(["WRONG_FACT", "NOT_WHAT_I_ASKED", "UPSETTING", "OTHER"]).optional(),
    /** The listener was shown that the keeper will see this question and answer. */
    share: z.boolean().optional(),
  })
  .refine((v) => v.rating === "NOT_RIGHT" || v.reason === undefined, { message: "reason_only_for_not_right" });

export type TurnFeedbackPayload = z.infer<typeof TurnFeedbackPayloadSchema>;
