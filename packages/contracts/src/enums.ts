import { z } from "zod";

/**
 * Stored enumerations follow the database CHECK constraints.
 * BUILD.md §3 names SERVICE and omits OWNER. memberships.role does the reverse.
 * SERVICE is an actor kind in the domain layer, not a membership role.
 * sessions.requested_mode omits NEUTRAL. effective_mode includes it.
 * assets.state includes FAILED. BUILD.md §3 does not draw that state.
 * turns.response_class includes NEUTRAL. BUILD.md AnswerEnvelope.outcome does not.
 */

export const MEMBERSHIP_ROLES = [
  "OWNER",
  "SUBJECT",
  "EXECUTOR",
  "CONTRIBUTOR",
  "REVIEWER",
  "VIEWER",
  "TRUST_OPERATOR",
] as const;
export const MembershipRoleSchema = z.enum(MEMBERSHIP_ROLES);
export type MembershipRole = z.infer<typeof MembershipRoleSchema>;

export const INVITATION_ROLES = ["EXECUTOR", "CONTRIBUTOR", "REVIEWER", "VIEWER"] as const;
export const InvitationRoleSchema = z.enum(INVITATION_ROLES);
export type InvitationRole = z.infer<typeof InvitationRoleSchema>;

export const SUBJECT_LIFECYCLE_STATES = [
  "DRAFT",
  "ENROLLED",
  "CAPTURING",
  "REVIEW_READY",
  "SEALED_LIVING",
  "ACTIVATION_PENDING",
  "ACTIVE_MEMORIAL",
  "FROZEN",
  "DELETION_PENDING",
  "DELETED",
] as const;
export const SubjectLifecycleStateSchema = z.enum(SUBJECT_LIFECYCLE_STATES);
export type SubjectLifecycleState = z.infer<typeof SubjectLifecycleStateSchema>;

/** Must equal the subject machine's events in @posthumous/core (checked by a services unit test). */
export const SUBJECT_EVENTS = [
  "enroll",
  "start_capture",
  "mark_review_ready",
  "seal",
  "revise",
  "request_activation",
  "reject_activation",
  "activate",
  "freeze",
  "restore",
  "request_deletion",
  "confirm_deleted",
  "open_posthumous",
] as const;
export const SubjectEventSchema = z.enum(SUBJECT_EVENTS);
export type SubjectEvent = z.infer<typeof SubjectEventSchema>;

export const ASSET_STATES = [
  "UPLOADING",
  "QUARANTINED",
  "SCANNED",
  "PROCESSING",
  "REVIEW_REQUIRED",
  "APPROVED",
  "REJECTED",
  "SUPERSEDED",
  "RESTRICTED",
  "DELETION_PENDING",
  "DELETED",
  "FAILED",
] as const;
export const AssetStateSchema = z.enum(ASSET_STATES);
export type AssetState = z.infer<typeof AssetStateSchema>;

export const ASSET_KINDS = [
  "AUDIO",
  "VIDEO",
  "IMAGE",
  "DOCUMENT",
  "TEXT",
  "EMAIL",
  "CHAT_EXPORT",
  "DATA",
  "CAPTURE_RESPONSE",
  "OTHER",
] as const;
export const AssetKindSchema = z.enum(ASSET_KINDS);
export type AssetKind = z.infer<typeof AssetKindSchema>;

export const GRANT_ACTIONS = [
  "ARCHIVE_VIEW",
  "MEMORIAL_TEXT",
  "MEMORIAL_VOICE",
  "MEMORIAL_VIDEO",
  "ORIGINAL_MEDIA",
  "CONTRIBUTE",
  "REVIEW",
  "EXPORT",
  "PREVIEW",
] as const;
export const GrantActionSchema = z.enum(GRANT_ACTIONS);
export type GrantAction = z.infer<typeof GrantActionSchema>;

export const CONSENT_PURPOSES = [
  "archive",
  "transcription",
  "biometric_match",
  "style_model",
  "voice_replica",
  "face_replica",
  "posthumous_text",
  "posthumous_voice",
  "posthumous_video",
  "provider_transfer",
  "export",
  "retention",
] as const;
export const ConsentPurposeSchema = z.enum(CONSENT_PURPOSES);
export type ConsentPurpose = z.infer<typeof ConsentPurposeSchema>;

export const CONSENT_DECISIONS = [
  "PENDING",
  "VERIFIED",
  "ACTIVE",
  "REVOKED",
  "EXPIRED",
  "REJECTED",
] as const;
export const ConsentDecisionSchema = z.enum(CONSENT_DECISIONS);
export type ConsentDecision = z.infer<typeof ConsentDecisionSchema>;

export const RESPONSE_CLASSES = [
  "ANSWER",
  "PARTIAL",
  "ABSTAIN",
  "BLOCK",
  "ORIGINAL_PLAYBACK",
  "NEUTRAL",
  /** The twin asks which of two or three stories is meant (ADR 0016 §13). */
  "CLARIFY",
] as const;
export const ResponseClassSchema = z.enum(RESPONSE_CLASSES);
export type ResponseClass = z.infer<typeof ResponseClassSchema>;

export const REQUESTED_MODES = [
  "ARCHIVE",
  "PREVIEW",
  "MEMORIAL_TEXT",
  "MEMORIAL_VOICE",
  "MEMORIAL_VIDEO",
] as const;
export const RequestedModeSchema = z.enum(REQUESTED_MODES);
export type RequestedMode = z.infer<typeof RequestedModeSchema>;

export const EFFECTIVE_MODES = [...REQUESTED_MODES, "NEUTRAL"] as const;
export const EffectiveModeSchema = z.enum(EFFECTIVE_MODES);
export type EffectiveMode = z.infer<typeof EffectiveModeSchema>;

export const SEGMENT_KINDS = [
  "UTTERANCE",
  "PARAGRAPH",
  "PAGE_REGION",
  "MESSAGE",
  "CAPTION",
  "OCR_LINE",
  "CAPTURE_ANSWER",
] as const;
export const SegmentKindSchema = z.enum(SEGMENT_KINDS);
export type SegmentKind = z.infer<typeof SegmentKindSchema>;

export const ATTRIBUTION_STATES = [
  "UNVERIFIED",
  "PROPOSED",
  "CONFIRMED",
  "UNKNOWN",
  "THIRD_PARTY",
] as const;
export const AttributionStateSchema = z.enum(ATTRIBUTION_STATES);
export type AttributionState = z.infer<typeof AttributionStateSchema>;

export const REVIEW_STATES = ["PENDING", "APPROVED", "REJECTED", "RESTRICTED"] as const;
export const ReviewStateSchema = z.enum(REVIEW_STATES);
export type ReviewState = z.infer<typeof ReviewStateSchema>;

export const WORKFLOW_JOB_STATES = [
  "PENDING",
  "RUNNING",
  "SUCCEEDED",
  "FAILED_RETRYABLE",
  "FAILED_PERMANENT",
  "POLICY_HOLD",
  "CANCELLED",
  "DEAD_LETTER",
] as const;
export const WorkflowJobStateSchema = z.enum(WORKFLOW_JOB_STATES);
export type WorkflowJobState = z.infer<typeof WorkflowJobStateSchema>;

export const UTTERANCE_KINDS = [
  "DIRECT",
  "CORROBORATED",
  "STYLE_ONLY",
  "UNKNOWN",
  "SYSTEM",
] as const;
export const UtteranceKindSchema = z.enum(UTTERANCE_KINDS);
export type UtteranceKind = z.infer<typeof UtteranceKindSchema>;

export const DISCLOSURES = ["AI_REPRESENTATION", "ORIGINAL_RECORDING", "SYSTEM"] as const;
export const DisclosureSchema = z.enum(DISCLOSURES);
export type Disclosure = z.infer<typeof DisclosureSchema>;

export const REPLICA_STATES = [
  "DISABLED",
  "ELIGIBILITY_PENDING",
  "PROVISIONING",
  "VALIDATING",
  "APPROVED",
  "ACTIVE",
  "SUSPENDED",
  "DELETING",
  "DELETED",
  "FAILED",
] as const;
export const ReplicaStateSchema = z.enum(REPLICA_STATES);
export type ReplicaState = z.infer<typeof ReplicaStateSchema>;

export const REPLICA_MODALITIES = ["VOICE", "FACE"] as const;
export const ReplicaModalitySchema = z.enum(REPLICA_MODALITIES);
export type ReplicaModality = z.infer<typeof ReplicaModalitySchema>;

export const SESSION_STATES = ["ACTIVE", "SUSPENDED", "CLOSED", "EXPIRED"] as const;
export const SessionStateSchema = z.enum(SESSION_STATES);
export type SessionState = z.infer<typeof SessionStateSchema>;

export const ERASURE_REQUEST_STATES = [
  "REQUESTED",
  "ACCESS_DENIED",
  "PURGING",
  "PURGE_PENDING",
  "COMPLETED",
  "FAILED",
] as const;
export const ErasureRequestStateSchema = z.enum(ERASURE_REQUEST_STATES);
export type ErasureRequestState = z.infer<typeof ErasureRequestStateSchema>;

export const ERASURE_TASK_STATES = ["PENDING", "DONE", "PURGE_PENDING", "FAILED", "HELD"] as const;
export const ErasureTaskStateSchema = z.enum(ERASURE_TASK_STATES);
export type ErasureTaskState = z.infer<typeof ErasureTaskStateSchema>;

export const ERASURE_SCOPES = ["ASSET", "SUBJECT"] as const;
export const ErasureScopeSchema = z.enum(ERASURE_SCOPES);
export type ErasureScope = z.infer<typeof ErasureScopeSchema>;

export const SNAPSHOT_STATUSES = [
  "DRAFT",
  "EVALUATING",
  "APPROVED",
  "PUBLISHED",
  "RETIRED",
  "REVOKED",
] as const;
export const SnapshotStatusSchema = z.enum(SNAPSHOT_STATUSES);
export type SnapshotStatus = z.infer<typeof SnapshotStatusSchema>;

export const AUTHORITY_CASE_TYPES = [
  "ACTIVATION",
  "DISPUTE",
  "FREEZE",
  "IDENTITY",
  "ERASURE_HOLD",
] as const;
export const AuthorityCaseTypeSchema = z.enum(AUTHORITY_CASE_TYPES);
export type AuthorityCaseType = z.infer<typeof AuthorityCaseTypeSchema>;

export const AUTHORITY_CASE_STATUSES = [
  "OPEN",
  "UNDER_REVIEW",
  "APPROVED",
  "REJECTED",
  "WITHDRAWN",
  "RESOLVED",
] as const;
export const AuthorityCaseStatusSchema = z.enum(AUTHORITY_CASE_STATUSES);
export type AuthorityCaseStatus = z.infer<typeof AuthorityCaseStatusSchema>;

export const UPLOAD_STATES = ["OPEN", "COMPLETING", "COMPLETED", "ABORTED", "EXPIRED"] as const;
export const UploadStateSchema = z.enum(UPLOAD_STATES);
export type UploadState = z.infer<typeof UploadStateSchema>;

export const EXPORT_STATES = ["REQUESTED", "BUILDING", "READY", "EXPIRED", "FAILED", "REVOKED"] as const;
export const ExportStateSchema = z.enum(EXPORT_STATES);
export type ExportState = z.infer<typeof ExportStateSchema>;

export const CAPTURE_SESSION_STATES = ["OPEN", "PAUSED", "COMPLETED", "ABANDONED"] as const;
export const CaptureSessionStateSchema = z.enum(CAPTURE_SESSION_STATES);
export type CaptureSessionState = z.infer<typeof CaptureSessionStateSchema>;

export const REVIEW_ITEM_STATES = ["OPEN", "ASSIGNED", "RESOLVED", "CANCELLED"] as const;
export const ReviewItemStateSchema = z.enum(REVIEW_ITEM_STATES);
export type ReviewItemState = z.infer<typeof ReviewItemStateSchema>;

export const REVIEW_DECISIONS = ["APPROVE", "REJECT", "RESTRICT", "CORRECT"] as const;
export const ReviewDecisionSchema = z.enum(REVIEW_DECISIONS);
export type ReviewDecision = z.infer<typeof ReviewDecisionSchema>;

export const REVIEW_TARGET_TYPES = [
  "ASSET",
  "SEGMENT",
  "CLAIM",
  "ENTITY_MERGE",
  "SPEAKER",
  "CONFLICT",
  "STYLE",
] as const;
export const ReviewTargetTypeSchema = z.enum(REVIEW_TARGET_TYPES);
export type ReviewTargetType = z.infer<typeof ReviewTargetTypeSchema>;

export const MISUSE_CATEGORIES = ["UNSAFE", "INACCURATE", "IMPERSONATION", "PRIVACY", "OTHER"] as const;
export const MisuseCategorySchema = z.enum(MISUSE_CATEGORIES);
export type MisuseCategory = z.infer<typeof MisuseCategorySchema>;

export const WORKSPACE_STATUSES = ["ACTIVE", "FROZEN", "DELETION_PENDING", "DELETED"] as const;
export const WorkspaceStatusSchema = z.enum(WORKSPACE_STATUSES);
export type WorkspaceStatus = z.infer<typeof WorkspaceStatusSchema>;

export const ASSERTION_KINDS = ["SUBJECT_DIRECT", "THIRD_PARTY", "DOCUMENTED", "INFERRED"] as const;
export const AssertionKindSchema = z.enum(ASSERTION_KINDS);
export type AssertionKind = z.infer<typeof AssertionKindSchema>;

export const CLAIM_POLARITIES = ["POSITIVE", "NEGATIVE"] as const;
export const ClaimPolaritySchema = z.enum(CLAIM_POLARITIES);
export type ClaimPolarity = z.infer<typeof ClaimPolaritySchema>;

export const CLAIM_MODALITIES = ["ASSERTED", "BELIEF", "HEARSAY", "HYPOTHETICAL", "UNKNOWN"] as const;
export const ClaimModalitySchema = z.enum(CLAIM_MODALITIES);
export type ClaimModality = z.infer<typeof ClaimModalitySchema>;

export const SENSITIVITIES = ["NORMAL", "RESTRICTED", "HIGH_RISK"] as const;
export const SensitivitySchema = z.enum(SENSITIVITIES);
export type Sensitivity = z.infer<typeof SensitivitySchema>;

export const CLAIM_EVIDENCE_ROLES = ["supports", "contradicts", "context_only"] as const;
export const ClaimEvidenceRoleSchema = z.enum(CLAIM_EVIDENCE_ROLES);
export type ClaimEvidenceRole = z.infer<typeof ClaimEvidenceRoleSchema>;

export const DATE_PRECISIONS = ["UNKNOWN", "DECADE", "YEAR", "MONTH", "DAY"] as const;
export const DatePrecisionSchema = z.enum(DATE_PRECISIONS);
export type DatePrecision = z.infer<typeof DatePrecisionSchema>;

export const TURN_STATES = ["PROCESSING", "COMMITTED", "CANCELLED", "FAILED", "OUTCOME_UNKNOWN"] as const;
export const TurnStateSchema = z.enum(TURN_STATES);
export type TurnState = z.infer<typeof TurnStateSchema>;

/** Actions the ABAC function accepts. Grant actions are a subset, not this list. */
export const ABAC_ACTIONS = [
  "capture",
  "manage_consent",
  "review_evidence",
  "preview",
  "revoke_consent",
  "nominate_executor",
  "request_activation",
  "activate_memorial",
  "review_activation",
  "pause",
  "export",
  "erase",
  "contribute",
  "review",
  "archive_view",
  "memorial_text",
  "memorial_voice",
  "memorial_video",
  "original_media",
  "freeze",
  "restore",
  "open_dispute",
  "manage_access",
  "review_dispute",
  "provision_replica",
  "suspend_replica",
  "create_session",
  "read_deletion_status",
  "read_case",
  "provider_transfer",
  "style_finetune",
  "open_posthumous",
  "approve_persona",
] as const;
export const AbacActionSchema = z.enum(ABAC_ACTIONS);
export type AbacAction = z.infer<typeof AbacActionSchema>;

export const ENUM_SCHEMAS = {
  membershipRole: MembershipRoleSchema,
  invitationRole: InvitationRoleSchema,
  subjectLifecycle: SubjectLifecycleStateSchema,
  assetState: AssetStateSchema,
  grantAction: GrantActionSchema,
  consentPurpose: ConsentPurposeSchema,
  consentDecision: ConsentDecisionSchema,
  responseClass: ResponseClassSchema,
  requestedMode: RequestedModeSchema,
  effectiveMode: EffectiveModeSchema,
  segmentKind: SegmentKindSchema,
  attributionState: AttributionStateSchema,
  reviewState: ReviewStateSchema,
  workflowJobState: WorkflowJobStateSchema,
  utteranceKind: UtteranceKindSchema,
  disclosure: DisclosureSchema,
  replicaState: ReplicaStateSchema,
  sessionState: SessionStateSchema,
  erasureRequestState: ErasureRequestStateSchema,
} as const;
