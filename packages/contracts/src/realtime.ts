import { z } from "zod";
import { EffectiveModeSchema, RequestedModeSchema, ResponseClassSchema, UtteranceKindSchema } from "./enums.js";
import { TimestampSchema, UuidSchema } from "./ids.js";
import { MAX_TEXT_INPUT_CHARS } from "./limits.js";

const generationId = z.number().int().nonnegative();
const seq = z.number().int().nonnegative();
const policyEpoch = z.number().int().nonnegative();

const common = {
  v: z.literal(1),
  sessionId: UuidSchema,
  generationId,
  seq,
  policyEpoch,
  timestamp: TimestampSchema,
};

const mediaModality = z.enum(["TEXT", "VOICE", "VIDEO", "ORIGINAL"]);

function sessionEvent<const T extends string, P extends z.ZodRawShape>(type: T, payload: P) {
  return z.strictObject({
    ...common,
    type: z.literal(type),
    payload: z.strictObject(payload),
  });
}

function turnEvent<const T extends string, P extends z.ZodRawShape>(type: T, payload: P) {
  return z.strictObject({
    ...common,
    type: z.literal(type),
    turnId: UuidSchema,
    payload: z.strictObject(payload),
  });
}

const VerifiedPayloadSchema = z
  .strictObject({
    text: z.string().min(1),
    citationIds: z.array(UuidSchema),
    kind: UtteranceKindSchema,
  })
  .superRefine((payload, ctx) => {
    const grounded = payload.kind === "DIRECT" || payload.kind === "CORROBORATED";
    const bare = payload.kind === "UNKNOWN" || payload.kind === "SYSTEM";
    if (grounded && payload.citationIds.length < 1) {
      ctx.addIssue({ code: "custom", message: "a grounded sentence needs a citation", path: ["citationIds"] });
    }
    if (bare && payload.citationIds.length > 0) {
      ctx.addIssue({ code: "custom", message: "a refusal or system sentence carries no citation", path: ["citationIds"] });
    }
  });

export const RealtimeEventSchema = z.discriminatedUnion("type", [
  sessionEvent("session.start", { requestedMode: RequestedModeSchema }),
  turnEvent("input.text", { text: z.string().min(1).max(MAX_TEXT_INPUT_CHARS) }),
  turnEvent("input.audio.start", {}),
  turnEvent("input.audio.end", {}),
  turnEvent("turn.interrupt", {}),
  sessionEvent("session.close", {}),
  sessionEvent("session.ready", { effectiveMode: EffectiveModeSchema, expiresAt: TimestampSchema }),
  turnEvent("asr.partial", { text: z.string() }),
  turnEvent("asr.final", { text: z.string().min(1) }),
  turnEvent("turn.processing", {
    stage: z.enum(["AUTHORIZE", "RETRIEVE", "PLAN", "VERIFY", "STYLE", "SAFETY"]),
  }),
  turnEvent("verified_utterance", {
    text: z.string().min(1),
    citationIds: z.array(UuidSchema),
    kind: UtteranceKindSchema,
  }).superRefine((event, ctx) => {
    const parsed = VerifiedPayloadSchema.safeParse(event.payload);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        ctx.addIssue({ code: "custom", message: issue.message, path: ["payload", ...issue.path] });
      }
    }
  }),
  turnEvent("evidence.available", { citationIds: z.array(UuidSchema).min(1) }),
  turnEvent("media.started", { modality: mediaModality }),
  turnEvent("media.ended", { modality: mediaModality }),
  turnEvent("turn.completed", { outcome: ResponseClassSchema }),
  sessionEvent("mode.changed", { from: EffectiveModeSchema, to: EffectiveModeSchema }),
  turnEvent("turn.cancelled", {}),
  sessionEvent("session.suspended", { reason: z.string().min(1) }),
  sessionEvent("quota.exhausted", { resource: z.string().min(1) }),
  sessionEvent("error", { code: z.string().min(1), detail: z.string().optional() }),
]);
export type RealtimeEvent = z.infer<typeof RealtimeEventSchema>;

export const REALTIME_EVENT_TYPES = [
  "session.start",
  "input.text",
  "input.audio.start",
  "input.audio.end",
  "turn.interrupt",
  "session.close",
  "session.ready",
  "asr.partial",
  "asr.final",
  "turn.processing",
  "verified_utterance",
  "evidence.available",
  "media.started",
  "media.ended",
  "turn.completed",
  "mode.changed",
  "turn.cancelled",
  "session.suspended",
  "quota.exhausted",
  "error",
] as const;
