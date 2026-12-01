import { z } from "zod";
import { ReplicaStateSchema } from "./enums";
import { UuidSchema } from "./ids";

export const VOICE_TERMS_VERSION = "voice-terms-2026-12";
export const POSTHUMOUS_TERMS_VERSION = "posthumous-terms-2026-12";

export const VoiceLanguageSchema = z.enum(["en", "vi", "multi"]);
export type VoiceLanguage = z.infer<typeof VoiceLanguageSchema>;

/** Fixed lines a cloner may hear in the cloned voice; there is no free-text synthesis endpoint (ADR 0007). */
export const VOICE_PREVIEW_IDS = ["greeting", "everyday", "warm", "question"] as const;
export const VoicePreviewIdSchema = z.enum(VOICE_PREVIEW_IDS);
export type VoicePreviewId = z.infer<typeof VoicePreviewIdSchema>;

export const AttestDeathRequestSchema = z.strictObject({ subjectId: UuidSchema });
export type AttestDeathRequest = z.infer<typeof AttestDeathRequestSchema>;

export const OpenPosthumousRequestSchema = z.strictObject({
  subjectId: UuidSchema,
  termsVersion: z.literal(POSTHUMOUS_TERMS_VERSION),
  includeVoice: z.boolean(),
});
export type OpenPosthumousRequest = z.infer<typeof OpenPosthumousRequestSchema>;

export const ConfirmVoiceTermsRequestSchema = z.strictObject({
  subjectId: UuidSchema,
  termsVersion: z.literal(VOICE_TERMS_VERSION),
});
export type ConfirmVoiceTermsRequest = z.infer<typeof ConfirmVoiceTermsRequestSchema>;

export const CreateVoiceReplicaRequestSchema = z.strictObject({
  subjectId: UuidSchema,
  displayName: z.string().trim().min(1).max(80),
  language: VoiceLanguageSchema,
});
export type CreateVoiceReplicaRequest = z.infer<typeof CreateVoiceReplicaRequestSchema>;

export const SubjectVoiceRequestSchema = z.strictObject({ subjectId: UuidSchema });
export type SubjectVoiceRequest = z.infer<typeof SubjectVoiceRequestSchema>;

export const AddVoiceSampleRequestSchema = z.strictObject({
  subjectId: UuidSchema,
  source: z.enum(["RECORDED", "UPLOADED"]),
});
export type AddVoiceSampleRequest = z.infer<typeof AddVoiceSampleRequestSchema>;

export const ReplicaRefRequestSchema = z.strictObject({ replicaId: UuidSchema });
export type ReplicaRefRequest = z.infer<typeof ReplicaRefRequestSchema>;

export const SampleRefRequestSchema = z.strictObject({ sampleId: UuidSchema });
export type SampleRefRequest = z.infer<typeof SampleRefRequestSchema>;

export const PreviewVoiceRequestSchema = z.strictObject({
  replicaId: UuidSchema,
  previewId: VoicePreviewIdSchema,
  language: z.enum(["en", "vi"]),
});
export type PreviewVoiceRequest = z.infer<typeof PreviewVoiceRequestSchema>;

export const SampleSourceSchema = z.enum(["RECORDED", "UPLOADED"]);

export const SampleMetricsSchema = z.strictObject({
  durationMs: z.number(),
  activeSpeechMs: z.number(),
  speechRatio: z.number(),
  rmsDbfs: z.number(),
  peakDbfs: z.number(),
  clipRatio: z.number(),
  dcOffset: z.number(),
  snrDb: z.number(),
  longestSilenceMs: z.number(),
  sampleRate: z.number(),
});
export type SampleMetricsDto = z.infer<typeof SampleMetricsSchema>;

export const VoiceSampleSchema = z.strictObject({
  id: UuidSchema.nullable(),
  status: z.enum(["ACCEPTED", "REJECTED", "DELETED"]),
  verdict: z.enum(["accept", "warn", "reject"]),
  reasons: z.array(z.string()),
  metrics: SampleMetricsSchema.nullable(),
  source: SampleSourceSchema,
  durationMs: z.number().int().nonnegative(),
  transcriptLanguage: z.string().nullable(),
  createdAt: z.string().nullable(),
  /** True when the take is telephone-band audio (8 kHz up to, but not including, 16 kHz). */
  bandLimited: z.boolean(),
});
export type VoiceSampleDto = z.infer<typeof VoiceSampleSchema>;

export const VoiceQualitySchema = z.strictObject({
  lang: z.enum(["en", "vi"]),
  pass: z.boolean(),
  meanTokenErrorRate: z.number(),
  meanToneErrorRate: z.number().nullable(),
  /** True when the reference set sent to the cloner includes phone-band audio. */
  bandLimited: z.boolean().optional(),
  probes: z.array(
    z.strictObject({
      probe: z.number().int(),
      tokenErrorRate: z.number(),
      charErrorRate: z.number(),
      toneErrorRate: z.number().nullable(),
      scriptOk: z.boolean(),
      pass: z.boolean(),
    }),
  ),
  evaluatedAt: z.string(),
});
export type VoiceQuality = z.infer<typeof VoiceQualitySchema>;

export const VoiceReplicaSchema = z.strictObject({
  id: UuidSchema,
  subjectId: UuidSchema,
  state: ReplicaStateSchema,
  displayName: z.string().nullable(),
  language: VoiceLanguageSchema.nullable(),
  provider: z.string(),
  failureCode: z.string().nullable(),
  quality: VoiceQualitySchema.nullable(),
  languages: z.array(z.string()),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type VoiceReplicaDto = z.infer<typeof VoiceReplicaSchema>;

export const VoiceOverviewSchema = z.strictObject({
  subjectId: UuidSchema,
  subjectState: z.string(),
  deceasedAttested: z.boolean(),
  voiceTermsAccepted: z.boolean(),
  posthumousTermsAccepted: z.boolean(),
  canManage: z.boolean(),
  replicas: z.array(VoiceReplicaSchema),
  samples: z.array(VoiceSampleSchema),
  acceptedSpeechMs: z.number().int().nonnegative(),
  minCloneSpeechMs: z.number().int().positive(),
  recommendedCloneSpeechMs: z.number().int().positive(),
  requestId: z.string(),
});
export type VoiceOverview = z.infer<typeof VoiceOverviewSchema>;
