import { z } from "zod";
import { ReplicaStateSchema } from "./enums";
import { UuidSchema } from "./ids";

export const VOICE_TERMS_VERSION = "voice-terms-2026-12";
export const POSTHUMOUS_TERMS_VERSION = "posthumous-terms-2026-12";

export const VoiceLanguageSchema = z.enum(["en", "vi", "multi"]);
export type VoiceLanguage = z.infer<typeof VoiceLanguageSchema>;

/** Six Vietnamese tone carriers. They are fixed server lines, not caller text (ADR 0007, ADR 0011 §5.2). */
export const TONE_PREVIEW_IDS = ["tone_ngang", "tone_huyen", "tone_sac", "tone_hoi", "tone_nga", "tone_nang"] as const;
export type TonePreviewId = (typeof TONE_PREVIEW_IDS)[number];

/** Fixed lines a cloner may hear in the cloned voice; there is no free-text synthesis endpoint (ADR 0007). */
export const VOICE_PREVIEW_IDS = ["greeting", "everyday", "warm", "question", ...TONE_PREVIEW_IDS] as const;
export const VoicePreviewIdSchema = z.enum(VOICE_PREVIEW_IDS);
export type VoicePreviewId = z.infer<typeof VoicePreviewIdSchema>;

export const ACTIVATION_GAPS = [
  "cut_not_accepted",
  "tone_lines_unplayed",
  "round_trip_failed",
  "speaker_not_measured",
  "speaker_failed",
] as const;
export const ActivationGapSchema = z.enum(ACTIVATION_GAPS);
export type ActivationGap = z.infer<typeof ActivationGapSchema>;

export interface ActivationGapInput {
  cutAccepted: boolean;
  spokenLanguages: readonly ("en" | "vi")[];
  playedPreviewIds: readonly string[];
  probes: readonly { pass: boolean }[];
  /** False when the mean token bar failed even though each stored probe passed. */
  roundTripPass?: boolean;
  speakerCriterion?: "pass" | "fail" | "not_measured" | null;
}

/** Every missing activation check, in a stable order. An empty list is the only permission to activate. */
export function activationGaps(input: ActivationGapInput): ActivationGap[] {
  const gaps: ActivationGap[] = [];
  if (!input.cutAccepted) gaps.push("cut_not_accepted");
  if (input.spokenLanguages.includes("vi")) {
    const played = new Set(input.playedPreviewIds);
    if (TONE_PREVIEW_IDS.some((id) => !played.has(id))) gaps.push("tone_lines_unplayed");
  }
  const everyProbe = input.probes.length > 0 && input.probes.every((probe) => probe.pass);
  const roundOk = input.roundTripPass === false ? false : everyProbe;
  if (!roundOk) gaps.push("round_trip_failed");
  const speaker = input.speakerCriterion ?? "not_measured";
  if (speaker === "fail") gaps.push("speaker_failed");
  else if (speaker !== "pass") gaps.push("speaker_not_measured");
  return gaps;
}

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

/** Builds a draft persona for all listeners from the passages usable today. */
export const PersonaDraftRequestSchema = z.strictObject({ subjectId: UuidSchema });
export type PersonaDraftRequest = z.infer<typeof PersonaDraftRequestSchema>;

export const PersonaVersionRefSchema = z.strictObject({ subjectId: UuidSchema, versionId: UuidSchema });
export type PersonaVersionRef = z.infer<typeof PersonaVersionRefSchema>;

export const ReplicaRefRequestSchema = z.strictObject({ replicaId: UuidSchema });
export type ReplicaRefRequest = z.infer<typeof ReplicaRefRequestSchema>;

export const PreviewEndedRequestSchema = z.strictObject({
  replicaId: UuidSchema,
  previewId: VoicePreviewIdSchema,
  language: z.enum(["en", "vi"]),
  token: z.string().min(20).max(2000),
});
export type PreviewEndedRequest = z.infer<typeof PreviewEndedRequestSchema>;

/** Accepting the clean minute needs the token that came with playing it. */
export const AcceptVoiceCutRequestSchema = z.strictObject({
  replicaId: UuidSchema,
  token: z.string().min(20).max(2000),
});
export type AcceptVoiceCutRequest = z.infer<typeof AcceptVoiceCutRequestSchema>;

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
  /** Diarized voices in the take, in order of first appearance. Labels are the stored speaker ids. */
  speakers: z.array(
    z.strictObject({
      label: z.string(),
      speechMs: z.number().int().nonnegative(),
      firstStartMs: z.number().int().nonnegative(),
    }),
  ),
  /** The speaker label the keeper chose as the person being memorialised. Null until chosen. */
  subjectSpeaker: z.string().nullable(),
  /** Two or more voices carry real speech, so the take stays out of the voice until the keeper chooses. */
  needsSubjectChoice: z.boolean(),
});
export type VoiceSampleDto = z.infer<typeof VoiceSampleSchema>;

export const SetSubjectSpeakerRequestSchema = z.strictObject({
  speaker: z.string().trim().min(1).max(64).nullable(),
});
export type SetSubjectSpeakerRequest = z.infer<typeof SetSubjectSpeakerRequestSchema>;

export const VOICE_QUALITY_FLAGS = ["similarity_unmeasured", "band_limited", "held_out_short"] as const;

export const VoiceCutSchema = z.strictObject({
  verification: z.enum(["verified", "unverified"]),
  spans: z.array(
    z.strictObject({
      sampleId: UuidSchema,
      startMs: z.number().int().nonnegative(),
      endMs: z.number().int().positive(),
    }),
  ),
  totalMs: z.number().int().positive(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  /** Storage key of the loudness-matched original the keeper hears. Not a secret. */
  objectKey: z.string().min(1),
  heldOutMs: z.number().int().nonnegative(),
  acceptedBy: UuidSchema.nullable(),
  acceptedAt: z.string().nullable(),
});
export type VoiceCut = z.infer<typeof VoiceCutSchema>;

export const PlayedLineSchema = z.strictObject({
  previewId: VoicePreviewIdSchema,
  language: z.enum(["en", "vi"]),
  accountId: UuidSchema,
  endedAt: z.string(),
});
export type PlayedLine = z.infer<typeof PlayedLineSchema>;

export const VoiceQualitySchema = z.strictObject({
  lang: z.enum(["en", "vi"]),
  pass: z.boolean(),
  /** Round trip only. Speaker likeness is `speakerCriterion`. */
  roundTripPass: z.boolean().optional(),
  meanTokenErrorRate: z.number(),
  meanToneErrorRate: z.number().nullable(),
  /** True when the reference set sent to the cloner includes phone-band audio. */
  bandLimited: z.boolean().optional(),
  speakerSimilarity: z.number().nullable().optional(),
  speakerCriterion: z.enum(["pass", "fail", "not_measured"]).optional(),
  /** Lowest genuine held-out window. Null when the floor was not measured. */
  speakerFloor: z.number().nullable().optional(),
  /** Held-out windows scored against the same reference as the probes. */
  speakerWindowCount: z.number().int().nonnegative().optional(),
  speakerReason: z.enum(["too_few_windows", "reference_unstable", "too_short_for_likeness"]).optional(),
  flags: z.array(z.enum(VOICE_QUALITY_FLAGS)).optional(),
  spokenLanguages: z.array(z.enum(["en", "vi"])).max(2).optional(),
  probes: z.array(
    z.strictObject({
      probe: z.number().int(),
      lang: z.enum(["en", "vi"]).optional(),
      tokenErrorRate: z.number(),
      charErrorRate: z.number(),
      toneErrorRate: z.number().nullable(),
      /** Acoustic (F0) Vietnamese tone error rate; null for English or when not measurable. Emitted by `scoreClone`. */
      f0ToneErrorRate: z.number().nullable().optional(),
      scriptOk: z.boolean(),
      pass: z.boolean(),
      /** Set when the line is shorter than 3 s: not judged for speaker likeness (ADR 0011 amendment 2026-12-02). */
      likenessReason: z.enum(["too_short_for_likeness"]).optional(),
    }),
  ),
  evaluatedAt: z.string(),
  /** Median loudness gain prior (dB, clamped to [-9, +9]) measured from Fish probe WAVs for 0 ms streaming anchor stall. */
  calibratedGainDb: z.number().min(-9).max(9).nullable().optional(),
  cut: VoiceCutSchema.optional(),
  playedLines: z.array(PlayedLineSchema).optional(),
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

/** The heir statement the keeper confirms. Bump the version when the wording changes (ADR 0007 amendment, mission X2). */
export const HEIR_ATTESTATION_VERSION = "heir-attestation-2026-12";

export const HEIR_RELATIONSHIPS = [
  "spouse_or_partner",
  "child",
  "parent",
  "sibling",
  "grandchild",
  "executor_or_administrator",
  "other_heir_with_authority",
] as const;
export const HeirRelationshipSchema = z.enum(HEIR_RELATIONSHIPS);
export type HeirRelationship = z.infer<typeof HeirRelationshipSchema>;

/** Fixed reasons only. Another heir or the estate withdraws a voice with one of these; there is no free text. */
export const HEIR_REVOKE_REASONS = ["other_heir_objects", "not_legal_heir", "estate_disputed", "recorded_in_error"] as const;
export const HeirRevokeReasonSchema = z.enum(HEIR_REVOKE_REASONS);
export type HeirRevokeReason = z.infer<typeof HeirRevokeReasonSchema>;

export const RecordHeirAttestationRequestSchema = z.strictObject({
  subjectId: UuidSchema,
  relationship: HeirRelationshipSchema,
  statementVersion: z.literal(HEIR_ATTESTATION_VERSION),
  /** The keeper ticked the statement. A request without the tick is refused. */
  confirmed: z.literal(true),
});
export type RecordHeirAttestationRequest = z.infer<typeof RecordHeirAttestationRequestSchema>;

export const RevokeHeirAttestationRequestSchema = z.strictObject({
  subjectId: UuidSchema,
  reason: HeirRevokeReasonSchema,
});
export type RevokeHeirAttestationRequest = z.infer<typeof RevokeHeirAttestationRequestSchema>;

/** A current (not withdrawn) heir attestation, as the studio shows it. */
export const HeirAttestationSchema = z.strictObject({
  id: UuidSchema,
  relationship: HeirRelationshipSchema,
  statementVersion: z.string(),
  attestedAt: z.string(),
  /** True when the signed-in keeper made this attestation. */
  attestedByYou: z.boolean(),
});
export type HeirAttestationDto = z.infer<typeof HeirAttestationSchema>;

export const VoiceOverviewSchema = z.strictObject({
  subjectId: UuidSchema,
  subjectState: z.string(),
  deceasedAttested: z.boolean(),
  voiceTermsAccepted: z.boolean(),
  posthumousTermsAccepted: z.boolean(),
  canManage: z.boolean(),
  /** Current heir attestations. Empty means a deceased person's voice cannot be activated yet. */
  heirAttestations: z.array(HeirAttestationSchema),
  replicas: z.array(VoiceReplicaSchema),
  samples: z.array(VoiceSampleSchema),
  acceptedSpeechMs: z.number().int().nonnegative(),
  minCloneSpeechMs: z.number().int().positive(),
  recommendedCloneSpeechMs: z.number().int().positive(),
  /** Shortest take the sample gate can keep. The total still has to reach `minCloneSpeechMs`. */
  minSampleSpeechMs: z.number().int().positive(),
  requestId: z.string(),
});
export type VoiceOverview = z.infer<typeof VoiceOverviewSchema>;
