import { z } from "zod";
import { AnswerEnvelopeSchema } from "./envelope";
import { EvidenceRefSchema } from "./evidence";
import { ClaimSchema } from "./evidence";
import {
  AssetKindSchema,
  AssetStateSchema,
  AttributionStateSchema,
  AuthorityCaseStatusSchema,
  AuthorityCaseTypeSchema,
  CaptureSessionStateSchema,
  DatePrecisionSchema,
  EffectiveModeSchema,
  ErasureRequestStateSchema,
  ErasureScopeSchema,
  ErasureTaskStateSchema,
  ExportStateSchema,
  GrantActionSchema,
  InvitationRoleSchema,
  MembershipRoleSchema,
  MisuseCategorySchema,
  ReplicaModalitySchema,
  ReplicaStateSchema,
  RequestedModeSchema,
  ResponseClassSchema,
  ReviewDecisionSchema,
  ReviewItemStateSchema,
  ReviewStateSchema,
  ReviewTargetTypeSchema,
  SegmentKindSchema,
  SessionStateSchema,
  SnapshotStatusSchema,
  SubjectEventSchema,
  SubjectLifecycleStateSchema,
  TurnStateSchema,
  WorkflowJobStateSchema,
  WorkspaceStatusSchema,
  ConsentDecisionSchema,
  ConsentPurposeSchema,
} from "./enums";
import { LocaleSchema, TimestampSchema, UuidSchema } from "./ids";
import { MAX_TEXT_INPUT_CHARS } from "./limits";

export const ProblemDetailsSchema = z.strictObject({
  type: z.string().min(1),
  title: z.string().min(1),
  status: z.number().int().min(400).max(599),
  detail: z.string().min(1).optional(),
  instance: z.string().min(1).optional(),
  code: z.string().min(1),
  requestId: UuidSchema,
});
export type ProblemDetails = z.infer<typeof ProblemDetailsSchema>;

export const PageQuerySchema = z.strictObject({
  cursor: z.string().min(1).optional(),
  limit: z.number().int().min(1).max(100).optional(),
});
export type PageQuery = z.infer<typeof PageQuerySchema>;

export function pageSchema<T extends z.ZodType>(item: T) {
  return z.strictObject({
    items: z.array(item),
    nextCursor: z.string().min(1).optional(),
    requestId: UuidSchema,
  });
}

const ScopeSchema = z.record(z.string(), z.unknown());

export const CreateWorkspaceRequestSchema = z.strictObject({
  name: z.string().min(1).max(200),
});
export type CreateWorkspaceRequest = z.infer<typeof CreateWorkspaceRequestSchema>;

export const WorkspaceResponseSchema = z.strictObject({
  id: UuidSchema,
  name: z.string().min(1).max(200),
  status: WorkspaceStatusSchema,
  region: z.string().min(1),
  policyVersion: z.string().min(1),
  policyEpoch: z.number().int().nonnegative(),
  requestId: UuidSchema,
});
export type WorkspaceResponse = z.infer<typeof WorkspaceResponseSchema>;

export const CreateSubjectRequestSchema = z.strictObject({
  workspaceId: UuidSchema,
  displayName: z.string().min(1).max(200),
  locale: LocaleSchema,
});
export type CreateSubjectRequest = z.infer<typeof CreateSubjectRequestSchema>;

export const GetSubjectRequestSchema = z.strictObject({ subjectId: UuidSchema });
export type GetSubjectRequest = z.infer<typeof GetSubjectRequestSchema>;

export const PatchSubjectRequestSchema = z
  .strictObject({
    subjectId: UuidSchema,
    displayName: z.string().min(1).max(200).optional(),
    locale: LocaleSchema.optional(),
  })
  .superRefine((body, ctx) => {
    if (body.displayName === undefined && body.locale === undefined) {
      ctx.addIssue({ code: "custom", message: "patch changes nothing", path: ["displayName"] });
    }
  });
export type PatchSubjectRequest = z.infer<typeof PatchSubjectRequestSchema>;

export const SubjectResponseSchema = z.strictObject({
  id: UuidSchema,
  workspaceId: UuidSchema,
  ownerAccountId: UuidSchema.nullable(),
  lifecycleState: SubjectLifecycleStateSchema,
  frozenFromState: SubjectLifecycleStateSchema.nullable(),
  displayName: z.string().min(1).max(200),
  locale: LocaleSchema,
  activeSnapshotId: UuidSchema.nullable(),
  policyEpoch: z.number().int().nonnegative(),
  requestId: UuidSchema,
});
export type SubjectResponse = z.infer<typeof SubjectResponseSchema>;

export const BeginConsentRequestSchema = z.strictObject({
  subjectId: UuidSchema,
  purpose: ConsentPurposeSchema,
  policyVersion: z.string().min(1),
  scope: ScopeSchema.optional(),
});
export type BeginConsentRequest = z.infer<typeof BeginConsentRequestSchema>;

export const RevokeConsentRequestSchema = z.strictObject({
  subjectId: UuidSchema,
  consentId: UuidSchema,
});
export type RevokeConsentRequest = z.infer<typeof RevokeConsentRequestSchema>;

export const ConsentResponseSchema = z.strictObject({
  id: UuidSchema,
  subjectId: UuidSchema,
  purpose: ConsentPurposeSchema,
  decision: ConsentDecisionSchema,
  version: z.number().int().positive(),
  requestId: UuidSchema,
});
export type ConsentResponse = z.infer<typeof ConsentResponseSchema>;

export const CreateInvitationRequestSchema = z.strictObject({
  subjectId: UuidSchema,
  role: InvitationRoleSchema,
  audienceId: UuidSchema.optional(),
  invitedEmail: z.email().optional(),
  expiresAt: TimestampSchema,
});
export type CreateInvitationRequest = z.infer<typeof CreateInvitationRequestSchema>;

export const InvitationResponseSchema = z.strictObject({
  id: UuidSchema,
  subjectId: UuidSchema,
  role: InvitationRoleSchema,
  expiresAt: TimestampSchema,
  requestId: UuidSchema,
});
export type InvitationResponse = z.infer<typeof InvitationResponseSchema>;

export const CreateInvitationResponseSchema = InvitationResponseSchema.extend({
  token: z.string().min(1).optional(),
  tokenRedacted: z.boolean().optional(),
});
export type CreateInvitationResponse = z.infer<typeof CreateInvitationResponseSchema>;

export const RevokeInvitationRequestSchema = z.strictObject({
  invitationId: UuidSchema,
  subjectId: UuidSchema.optional(),
});
export type RevokeInvitationRequest = z.infer<typeof RevokeInvitationRequestSchema>;

export const TransitionSubjectRequestSchema = z.strictObject({
  subjectId: UuidSchema,
  event: SubjectEventSchema,
});
export type TransitionSubjectRequest = z.infer<typeof TransitionSubjectRequestSchema>;

export const RecordConsentEventRequestSchema = z.strictObject({
  subjectId: UuidSchema,
  purpose: ConsentPurposeSchema,
  version: z.number().int().positive(),
  decision: ConsentDecisionSchema,
  policyVersion: z.string().min(1),
  scope: ScopeSchema.optional(),
});
export type RecordConsentEventRequest = z.infer<typeof RecordConsentEventRequestSchema>;

export const ConsentStateEntrySchema = z.strictObject({
  purpose: ConsentPurposeSchema,
  state: ConsentDecisionSchema,
  version: z.number().int().positive(),
});
export type ConsentStateEntry = z.infer<typeof ConsentStateEntrySchema>;

export const ConsentStateResponseSchema = z.strictObject({
  subjectId: UuidSchema,
  items: z.array(ConsentStateEntrySchema),
  requestId: UuidSchema,
});
export type ConsentStateResponse = z.infer<typeof ConsentStateResponseSchema>;

export const RevokeMembershipRequestSchema = z.strictObject({ membershipId: UuidSchema });
export type RevokeMembershipRequest = z.infer<typeof RevokeMembershipRequestSchema>;

export const ListMembersRequestSchema = z.strictObject({ subjectId: UuidSchema });
export type ListMembersRequest = z.infer<typeof ListMembersRequestSchema>;

export const MemberResponseSchema = z.strictObject({
  id: UuidSchema,
  accountId: UuidSchema,
  role: MembershipRoleSchema,
  status: z.string().min(1),
  subjectId: UuidSchema.nullable(),
  requestId: UuidSchema.optional(),
});
export type MemberResponse = z.infer<typeof MemberResponseSchema>;

export const MemberListResponseSchema = z.strictObject({
  items: z.array(MemberResponseSchema),
  requestId: UuidSchema,
});
export type MemberListResponse = z.infer<typeof MemberListResponseSchema>;

export const WorkspaceSummarySchema = z.strictObject({
  id: UuidSchema,
  name: z.string().min(1).max(200),
  status: WorkspaceStatusSchema,
  policyEpoch: z.number().int().nonnegative(),
});
export type WorkspaceSummary = z.infer<typeof WorkspaceSummarySchema>;

export const WorkspaceListResponseSchema = z.strictObject({
  items: z.array(WorkspaceSummarySchema),
  requestId: UuidSchema,
});
export type WorkspaceListResponse = z.infer<typeof WorkspaceListResponseSchema>;

export const AuthorityCaseDecisionRequestSchema = z.strictObject({
  caseId: UuidSchema,
  decision: z.enum(["APPROVE", "REJECT"]),
});
export type AuthorityCaseDecisionRequest = z.infer<typeof AuthorityCaseDecisionRequestSchema>;

export const AcceptInvitationRequestSchema = z.strictObject({
  token: z.string().min(20),
});
export type AcceptInvitationRequest = z.infer<typeof AcceptInvitationRequestSchema>;

export const AcceptInvitationResponseSchema = z.strictObject({
  invitationId: UuidSchema.optional(),
  workspaceId: UuidSchema,
  subjectId: UuidSchema,
  role: InvitationRoleSchema,
  requestId: UuidSchema,
});
export type AcceptInvitationResponse = z.infer<typeof AcceptInvitationResponseSchema>;

export const CreateGrantRequestSchema = z.strictObject({
  subjectId: UuidSchema,
  granteeAccountId: UuidSchema,
  action: GrantActionSchema,
  audienceId: UuidSchema.optional(),
  expiresAt: TimestampSchema.optional(),
});
export type CreateGrantRequest = z.infer<typeof CreateGrantRequestSchema>;

export const ListGrantsRequestSchema = z.strictObject({
  subjectId: UuidSchema,
  cursor: z.string().min(1).optional(),
  limit: z.number().int().min(1).max(100).optional(),
});
export type ListGrantsRequest = z.infer<typeof ListGrantsRequestSchema>;

export const RevokeGrantRequestSchema = z.strictObject({
  subjectId: UuidSchema,
  grantId: UuidSchema,
});
export type RevokeGrantRequest = z.infer<typeof RevokeGrantRequestSchema>;

export const GrantResponseSchema = z.strictObject({
  id: UuidSchema,
  subjectId: UuidSchema,
  granteeAccountId: UuidSchema,
  action: GrantActionSchema,
  audienceId: UuidSchema.nullable(),
  version: z.number().int().positive(),
  validFrom: TimestampSchema,
  expiresAt: TimestampSchema.nullable(),
  revokedAt: TimestampSchema.nullable(),
  requestId: UuidSchema,
});
export type GrantResponse = z.infer<typeof GrantResponseSchema>;

export const GrantListResponseSchema = pageSchema(GrantResponseSchema.omit({ requestId: true }));
export type GrantListResponse = z.infer<typeof GrantListResponseSchema>;

export const CreateCaptureSessionRequestSchema = z.strictObject({
  subjectId: UuidSchema,
  promptPack: z.string().min(1),
  locale: LocaleSchema,
});
export type CreateCaptureSessionRequest = z.infer<typeof CreateCaptureSessionRequestSchema>;

export const GetCaptureSessionRequestSchema = z.strictObject({
  subjectId: UuidSchema,
  captureSessionId: UuidSchema,
});
export type GetCaptureSessionRequest = z.infer<typeof GetCaptureSessionRequestSchema>;

export const CaptureSessionResponseSchema = z.strictObject({
  id: UuidSchema,
  subjectId: UuidSchema,
  promptPack: z.string().min(1),
  locale: LocaleSchema,
  state: CaptureSessionStateSchema,
  progress: ScopeSchema,
  requestId: UuidSchema,
});
export type CaptureSessionResponse = z.infer<typeof CaptureSessionResponseSchema>;

export const CreateUploadRequestSchema = z.strictObject({
  subjectId: UuidSchema,
  kind: AssetKindSchema,
  filename: z.string().min(1).max(255),
  expectedBytes: z.number().int().positive().max(2_147_483_648),
  declaredMime: z.string().min(1),
  rightsAssertion: z.string().min(1),
  declaredPurpose: ConsentPurposeSchema,
  audienceId: UuidSchema.optional(),
});
export type CreateUploadRequest = z.infer<typeof CreateUploadRequestSchema>;

export const UploadIntentResponseSchema = z.strictObject({
  uploadId: UuidSchema,
  assetId: UuidSchema,
  blobId: UuidSchema,
  partSizeBytes: z.number().int().positive(),
  expiresAt: TimestampSchema,
  requestId: UuidSchema,
});
export type UploadIntentResponse = z.infer<typeof UploadIntentResponseSchema>;

export const AuthorizePartsRequestSchema = z.strictObject({
  uploadId: UuidSchema,
  partNumbers: z.array(z.number().int().positive()).min(1),
});
export type AuthorizePartsRequest = z.infer<typeof AuthorizePartsRequestSchema>;

export const AuthorizePartsResponseSchema = z.strictObject({
  uploadId: UuidSchema,
  parts: z.array(z.strictObject({ partNumber: z.number().int().positive(), url: z.url() })).min(1),
  requestId: UuidSchema,
});
export type AuthorizePartsResponse = z.infer<typeof AuthorizePartsResponseSchema>;

export const CompleteUploadRequestSchema = z.strictObject({
  uploadId: UuidSchema,
  parts: z.array(z.strictObject({ partNumber: z.number().int().positive(), etag: z.string().min(1) })).min(1),
});
export type CompleteUploadRequest = z.infer<typeof CompleteUploadRequestSchema>;

export const UploadDecisionRequestSchema = z.strictObject({
  subjectId: UuidSchema,
  assetId: UuidSchema,
  decision: z.enum(["APPROVE", "REJECT"]),
});
export type UploadDecisionRequest = z.infer<typeof UploadDecisionRequestSchema>;

export const AssetResponseSchema = z.strictObject({
  id: UuidSchema,
  subjectId: UuidSchema,
  kind: AssetKindSchema,
  state: AssetStateSchema,
  contentSha256: z.string().nullable(),
  requestId: UuidSchema,
});
export type AssetResponse = z.infer<typeof AssetResponseSchema>;

export const ListAssetsRequestSchema = z.strictObject({
  subjectId: UuidSchema,
  state: AssetStateSchema.optional(),
  cursor: z.string().min(1).optional(),
  limit: z.number().int().min(1).max(100).optional(),
});
export type ListAssetsRequest = z.infer<typeof ListAssetsRequestSchema>;

export const AssetListResponseSchema = pageSchema(AssetResponseSchema.omit({ requestId: true }));
export type AssetListResponse = z.infer<typeof AssetListResponseSchema>;

export const ProcessingStatusResponseSchema = z.strictObject({
  assetId: UuidSchema,
  state: AssetStateSchema,
  failureCode: z.string().nullable(),
  jobs: z.array(
    z.strictObject({
      id: UuidSchema,
      type: z.string().min(1),
      state: WorkflowJobStateSchema,
      errorCode: z.string().nullable(),
    }),
  ),
  requestId: UuidSchema,
});
export type ProcessingStatusResponse = z.infer<typeof ProcessingStatusResponseSchema>;

export const ReprocessRequestSchema = z.strictObject({ assetId: UuidSchema });
export type ReprocessRequest = z.infer<typeof ReprocessRequestSchema>;

export const JobResponseSchema = z.strictObject({
  id: UuidSchema,
  type: z.string().min(1),
  state: WorkflowJobStateSchema,
  attempts: z.number().int().nonnegative(),
  errorCode: z.string().nullable(),
  requestId: UuidSchema,
});
export type JobResponse = z.infer<typeof JobResponseSchema>;

export const ListJobsRequestSchema = PageQuerySchema;
export type ListJobsRequest = z.infer<typeof ListJobsRequestSchema>;

export const JobListResponseSchema = pageSchema(JobResponseSchema.omit({ requestId: true }));
export type JobListResponse = z.infer<typeof JobListResponseSchema>;

export const ListSegmentsRequestSchema = z.strictObject({
  assetId: UuidSchema,
  cursor: z.string().min(1).optional(),
  limit: z.number().int().min(1).max(100).optional(),
});
export type ListSegmentsRequest = z.infer<typeof ListSegmentsRequestSchema>;

export const SegmentResponseSchema = z.strictObject({
  id: UuidSchema,
  assetId: UuidSchema,
  kind: SegmentKindSchema,
  version: z.number().int().positive(),
  startMs: z.number().int().nonnegative().nullable(),
  endMs: z.number().int().nonnegative().nullable(),
  page: z.number().int().positive().nullable(),
  charStart: z.number().int().nonnegative().nullable(),
  charEnd: z.number().int().nonnegative().nullable(),
  attributionState: AttributionStateSchema,
  reviewState: ReviewStateSchema,
});
export type SegmentResponse = z.infer<typeof SegmentResponseSchema>;

export const SegmentListResponseSchema = pageSchema(SegmentResponseSchema);
export type SegmentListResponse = z.infer<typeof SegmentListResponseSchema>;

export const PlaybackTokenRequestSchema = z.strictObject({ segmentId: UuidSchema });
export type PlaybackTokenRequest = z.infer<typeof PlaybackTokenRequestSchema>;

export const PlaybackTokenResponseSchema = z.strictObject({
  segmentId: UuidSchema,
  token: z.string().min(1),
  expiresAt: TimestampSchema,
  requestId: UuidSchema,
});
export type PlaybackTokenResponse = z.infer<typeof PlaybackTokenResponseSchema>;

export const ListReviewsRequestSchema = z.strictObject({
  subjectId: UuidSchema,
  cursor: z.string().min(1).optional(),
  limit: z.number().int().min(1).max(100).optional(),
});
export type ListReviewsRequest = z.infer<typeof ListReviewsRequestSchema>;

export const ReviewItemResponseSchema = z.strictObject({
  id: UuidSchema,
  subjectId: UuidSchema,
  targetType: ReviewTargetTypeSchema,
  targetId: UuidSchema,
  state: ReviewItemStateSchema,
  decision: ReviewDecisionSchema.nullable(),
  version: z.number().int().positive(),
  requestId: UuidSchema,
});
export type ReviewItemResponse = z.infer<typeof ReviewItemResponseSchema>;

export const ReviewListResponseSchema = pageSchema(ReviewItemResponseSchema.omit({ requestId: true }));
export type ReviewListResponse = z.infer<typeof ReviewListResponseSchema>;

export const ReviewDecisionRequestSchema = z.strictObject({
  reviewId: UuidSchema,
  decision: ReviewDecisionSchema,
  expectedVersion: z.number().int().positive(),
  note: z.string().max(2000).optional(),
});
export type ReviewDecisionRequest = z.infer<typeof ReviewDecisionRequestSchema>;

export const ListClaimsRequestSchema = z.strictObject({
  subjectId: UuidSchema,
  cursor: z.string().min(1).optional(),
  limit: z.number().int().min(1).max(100).optional(),
});
export type ListClaimsRequest = z.infer<typeof ListClaimsRequestSchema>;

export const ClaimListResponseSchema = pageSchema(ClaimSchema);
export type ClaimListResponse = z.infer<typeof ClaimListResponseSchema>;

export const ClaimEvidenceResponseSchema = z.strictObject({
  claimId: UuidSchema,
  evidence: z.array(EvidenceRefSchema),
  requestId: UuidSchema,
});
export type ClaimEvidenceResponse = z.infer<typeof ClaimEvidenceResponseSchema>;

export const SearchRequestSchema = z.strictObject({
  subjectId: UuidSchema,
  query: z.string().min(1).max(MAX_TEXT_INPUT_CHARS),
  cursor: z.string().min(1).optional(),
  limit: z.number().int().min(1).max(100).optional(),
});
export type SearchRequest = z.infer<typeof SearchRequestSchema>;

export const SearchHitSchema = z.strictObject({
  segmentId: UuidSchema,
  assetId: UuidSchema,
  snippet: z.string(),
  startMs: z.number().int().nonnegative().optional(),
  page: z.number().int().positive().optional(),
});
export type SearchHit = z.infer<typeof SearchHitSchema>;

export const SearchResponseSchema = pageSchema(SearchHitSchema);
export type SearchResponse = z.infer<typeof SearchResponseSchema>;

export const TimelineRequestSchema = GetSubjectRequestSchema;
export type TimelineRequest = z.infer<typeof TimelineRequestSchema>;

export const TimelineEventSchema = z.strictObject({
  id: UuidSchema,
  eventType: z.string().min(1),
  datePrecision: DatePrecisionSchema,
  reviewState: ReviewStateSchema,
});
export type TimelineEvent = z.infer<typeof TimelineEventSchema>;

export const TimelineResponseSchema = z.strictObject({
  items: z.array(TimelineEventSchema),
  requestId: UuidSchema,
});
export type TimelineResponse = z.infer<typeof TimelineResponseSchema>;

export const CreateSnapshotRequestSchema = z.strictObject({ subjectId: UuidSchema });
export type CreateSnapshotRequest = z.infer<typeof CreateSnapshotRequestSchema>;

export const PublishSnapshotRequestSchema = z.strictObject({
  snapshotId: UuidSchema,
  expectedVersion: z.number().int().positive(),
});
export type PublishSnapshotRequest = z.infer<typeof PublishSnapshotRequestSchema>;

export const SnapshotResponseSchema = z.strictObject({
  id: UuidSchema,
  subjectId: UuidSchema,
  version: z.number().int().positive(),
  status: SnapshotStatusSchema,
  requestId: UuidSchema,
});
export type SnapshotResponse = z.infer<typeof SnapshotResponseSchema>;

export const CreateActivationCaseRequestSchema = z.strictObject({ subjectId: UuidSchema });
export type CreateActivationCaseRequest = z.infer<typeof CreateActivationCaseRequestSchema>;

export const ActivationDecisionRequestSchema = z.strictObject({
  caseId: UuidSchema,
  decision: z.enum(["APPROVED", "REJECTED"]),
});
export type ActivationDecisionRequest = z.infer<typeof ActivationDecisionRequestSchema>;

export const OpenDisputeRequestSchema = z.strictObject({
  subjectId: UuidSchema,
  reason: z.string().min(1).max(2000),
});
export type OpenDisputeRequest = z.infer<typeof OpenDisputeRequestSchema>;

export const FreezeRequestSchema = z.strictObject({
  subjectId: UuidSchema,
  reason: z.string().min(1).max(2000),
});
export type FreezeRequest = z.infer<typeof FreezeRequestSchema>;

export const AuthorityCaseResponseSchema = z.strictObject({
  id: UuidSchema,
  subjectId: UuidSchema,
  type: AuthorityCaseTypeSchema,
  status: AuthorityCaseStatusSchema,
  requiredApprovals: z.number().int().positive(),
  approvalCount: z.number().int().nonnegative(),
  requestId: UuidSchema,
});
export type AuthorityCaseResponse = z.infer<typeof AuthorityCaseResponseSchema>;

export const CreateReplicaRequestSchema = z.strictObject({
  subjectId: UuidSchema,
  modality: ReplicaModalitySchema,
});
export type CreateReplicaRequest = z.infer<typeof CreateReplicaRequestSchema>;

/** Status only. Vendor secret ids and weights are not on this contract. */
export const ReplicaResponseSchema = z.strictObject({
  id: UuidSchema,
  subjectId: UuidSchema,
  modality: ReplicaModalitySchema,
  state: ReplicaStateSchema,
  consentVersion: z.number().int().positive(),
  requestId: UuidSchema,
});
export type ReplicaResponse = z.infer<typeof ReplicaResponseSchema>;

export const ReplicaListResponseSchema = pageSchema(ReplicaResponseSchema.omit({ requestId: true }));
export type ReplicaListResponse = z.infer<typeof ReplicaListResponseSchema>;

export const SuspendReplicaRequestSchema = z.strictObject({ replicaId: UuidSchema });
export type SuspendReplicaRequest = z.infer<typeof SuspendReplicaRequestSchema>;

export const CreateSessionRequestSchema = z.strictObject({
  subjectId: UuidSchema,
  requestedMode: RequestedModeSchema,
});
export type CreateSessionRequest = z.infer<typeof CreateSessionRequestSchema>;

export const SessionResponseSchema = z.strictObject({
  id: UuidSchema,
  subjectId: UuidSchema,
  requestedMode: RequestedModeSchema,
  effectiveMode: EffectiveModeSchema,
  state: SessionStateSchema,
  policyEpoch: z.number().int().nonnegative(),
  generationId: z.number().int().nonnegative(),
  expiresAt: TimestampSchema,
  requestId: UuidSchema,
});
export type SessionResponse = z.infer<typeof SessionResponseSchema>;

export const SubmitTurnRequestSchema = z
  .strictObject({
    sessionId: UuidSchema,
    requestId: z.string().min(1),
    text: z.string().min(1).max(MAX_TEXT_INPUT_CHARS).optional(),
  })
  .superRefine((body, ctx) => {
    if (body.text === undefined) {
      ctx.addIssue({ code: "custom", message: "a turn needs text", path: ["text"] });
    }
  });
export type SubmitTurnRequest = z.infer<typeof SubmitTurnRequestSchema>;

export const TurnResponseSchema = z.strictObject({
  id: UuidSchema,
  sessionId: UuidSchema,
  seq: z.number().int().nonnegative(),
  state: TurnStateSchema,
  responseClass: ResponseClassSchema,
  envelope: AnswerEnvelopeSchema,
  requestId: UuidSchema,
});
export type TurnResponse = z.infer<typeof TurnResponseSchema>;

export const InterruptRequestSchema = z.strictObject({ sessionId: UuidSchema });
export type InterruptRequest = z.infer<typeof InterruptRequestSchema>;

export const InterruptResponseSchema = z.strictObject({
  sessionId: UuidSchema,
  generationId: z.number().int().nonnegative(),
  state: TurnStateSchema,
  requestId: UuidSchema,
});
export type InterruptResponse = z.infer<typeof InterruptResponseSchema>;

export const RtcTokenRequestSchema = z.strictObject({ sessionId: UuidSchema });
export type RtcTokenRequest = z.infer<typeof RtcTokenRequestSchema>;

export const RtcTokenResponseSchema = z.strictObject({
  sessionId: UuidSchema,
  token: z.string().min(1),
  expiresAt: TimestampSchema,
  requestId: UuidSchema,
});
export type RtcTokenResponse = z.infer<typeof RtcTokenResponseSchema>;

export const CloseSessionRequestSchema = z.strictObject({ sessionId: UuidSchema });
export type CloseSessionRequest = z.infer<typeof CloseSessionRequestSchema>;

export const CreateExportRequestSchema = z.strictObject({
  subjectId: UuidSchema,
  scopeManifest: ScopeSchema,
});
export type CreateExportRequest = z.infer<typeof CreateExportRequestSchema>;

export const ExportResponseSchema = z.strictObject({
  id: UuidSchema,
  subjectId: UuidSchema,
  state: ExportStateSchema,
  expiresAt: TimestampSchema.nullable(),
  downloadToken: z.string().min(1).optional(),
  requestId: UuidSchema,
});
export type ExportResponse = z.infer<typeof ExportResponseSchema>;

export const CreateErasureRequestSchema = z.strictObject({
  subjectId: UuidSchema,
  scope: ErasureScopeSchema,
  targetId: UuidSchema,
  confirm: z.literal(true),
});
export type CreateErasureRequest = z.infer<typeof CreateErasureRequestSchema>;

export const ErasureResponseSchema = z.strictObject({
  id: UuidSchema,
  subjectId: UuidSchema,
  scope: ErasureScopeSchema,
  state: ErasureRequestStateSchema,
  tasks: z.array(
    z.strictObject({
      id: UuidSchema,
      targetType: z.string().min(1),
      state: ErasureTaskStateSchema,
    }),
  ),
  requestId: UuidSchema,
});
export type ErasureResponse = z.infer<typeof ErasureResponseSchema>;

export const CreateReportRequestSchema = z.strictObject({
  category: MisuseCategorySchema,
  note: z.string().max(2000).optional(),
  subjectId: UuidSchema.optional(),
  sessionId: UuidSchema.optional(),
  turnId: UuidSchema.optional(),
});
export type CreateReportRequest = z.infer<typeof CreateReportRequestSchema>;

export const ReportResponseSchema = z.strictObject({
  id: UuidSchema,
  state: z.enum(["OPEN", "TRIAGED", "RESOLVED"]),
  requestId: UuidSchema,
});
export type ReportResponse = z.infer<typeof ReportResponseSchema>;

export const GetByIdRequestSchema = z.strictObject({ id: UuidSchema });
export type GetByIdRequest = z.infer<typeof GetByIdRequestSchema>;
