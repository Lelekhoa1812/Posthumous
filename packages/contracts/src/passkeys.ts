import { z } from "zod";
import { UuidSchema } from "./ids";

/**
 * Passkeys (WebAuthn) as a second factor for step-up (ADR 0012). The browser ceremony objects are passed through
 * unchanged to @simplewebauthn/server, which performs the cryptographic checks. These schemas only bound their size
 * and shape before that.
 */

const CeremonyResponseSchema = z.record(z.string(), z.unknown()).refine((v) => JSON.stringify(v).length <= 16_384, {
  message: "passkey_response_too_large",
});

export const PasskeyChallengeResponseSchema = z.strictObject({
  challengeId: UuidSchema,
  expiresAt: z.iso.datetime(),
  /** Options object for the browser (navigator.credentials.create or get), as produced by @simplewebauthn/server. */
  options: z.record(z.string(), z.unknown()),
});
export type PasskeyChallengeResponse = z.infer<typeof PasskeyChallengeResponseSchema>;

export const FinishPasskeyRegistrationRequestSchema = z.strictObject({
  challengeId: UuidSchema,
  response: CeremonyResponseSchema,
  label: z.string().trim().min(1).max(60).optional(),
});
export type FinishPasskeyRegistrationRequest = z.infer<typeof FinishPasskeyRegistrationRequestSchema>;

export const FinishPasskeyStepUpRequestSchema = z.strictObject({
  challengeId: UuidSchema,
  response: CeremonyResponseSchema,
});
export type FinishPasskeyStepUpRequest = z.infer<typeof FinishPasskeyStepUpRequestSchema>;

export const PasskeySummarySchema = z.strictObject({
  id: UuidSchema,
  label: z.string(),
  createdAt: z.iso.datetime(),
  lastUsedAt: z.iso.datetime().nullable(),
});
export type PasskeySummary = z.infer<typeof PasskeySummarySchema>;

export const PasskeyListResponseSchema = z.strictObject({
  passkeys: z.array(PasskeySummarySchema),
  /** False when the server has no WebAuthn relying-party configuration, so the UI hides passkey options. */
  available: z.boolean(),
});
export type PasskeyListResponse = z.infer<typeof PasskeyListResponseSchema>;
