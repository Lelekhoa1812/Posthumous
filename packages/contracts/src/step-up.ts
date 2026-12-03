import { z } from "zod";
import { UuidSchema } from "./ids";

/** Six decimal digits from the Neon Auth email code. Nothing else is accepted. */
export const StepUpCodeSchema = z.string().regex(/^\d{6}$/);

export const VerifyStepUpRequestSchema = z.strictObject({
  code: StepUpCodeSchema,
});
export type VerifyStepUpRequest = z.infer<typeof VerifyStepUpRequestSchema>;

export const StepUpRequestResponseSchema = z.strictObject({
  expiresAt: z.iso.datetime(),
  codeLength: z.literal(6),
  requestId: UuidSchema,
});
export type StepUpRequestResponse = z.infer<typeof StepUpRequestResponseSchema>;

export const StepUpVerifyResponseSchema = z.strictObject({
  verifiedUntil: z.iso.datetime(),
  requestId: UuidSchema,
});
export type StepUpVerifyResponse = z.infer<typeof StepUpVerifyResponseSchema>;
