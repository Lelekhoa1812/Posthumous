import { z } from "zod";
import { GrantActionSchema, MembershipRoleSchema } from "./enums";
import { TimestampSchema, UuidSchema } from "./ids";

export const LISTENER_DISCLOSURE_VERSION = "listener-ai-disclosure-2026-12" as const;

export const FamilyInviteCreateRequestSchema = z.strictObject({
  subjectId: UuidSchema,
  audienceId: UuidSchema.optional(),
  inviteLabel: z.string().min(1).max(120).optional(),
  allowTalk: z.boolean().default(false),
  expiresAt: TimestampSchema,
});
export type FamilyInviteCreateRequest = z.infer<typeof FamilyInviteCreateRequestSchema>;

export const InvitationPreviewSchema = z.strictObject({
  subjectDisplayName: z.string().min(1),
  keeperDisplayName: z.string().min(1).nullable(),
  voiceActive: z.boolean(),
  inviteLabel: z.string().nullable(),
  expiresAt: TimestampSchema,
});
export type InvitationPreview = z.infer<typeof InvitationPreviewSchema>;

export const PeekInvitationRequestSchema = z.strictObject({ token: z.string().min(20) });
export type PeekInvitationRequest = z.infer<typeof PeekInvitationRequestSchema>;

export const AcceptFamilyInvitationRequestSchema = z.strictObject({
  token: z.string().min(20),
  confirmAdult: z.literal(true),
  disclosureVersion: z.literal(LISTENER_DISCLOSURE_VERSION),
});
export type AcceptFamilyInvitationRequest = z.infer<typeof AcceptFamilyInvitationRequestSchema>;

export const AudienceSummarySchema = z.strictObject({
  id: UuidSchema,
  name: z.string().min(1),
});
export type AudienceSummary = z.infer<typeof AudienceSummarySchema>;

export const AudienceListResponseSchema = z.strictObject({
  items: z.array(AudienceSummarySchema),
  requestId: UuidSchema,
});
export type AudienceListResponse = z.infer<typeof AudienceListResponseSchema>;

export const PersonGrantSummarySchema = z.strictObject({
  memorialText: z.boolean(),
  memorialVoice: z.boolean(),
});
export type PersonGrantSummary = z.infer<typeof PersonGrantSummarySchema>;

export const PersonRowSchema = z.strictObject({
  kind: z.enum(["member", "pending"]),
  membershipId: UuidSchema.nullable(),
  invitationId: UuidSchema.nullable(),
  accountId: UuidSchema.nullable(),
  displayName: z.string().min(1),
  role: MembershipRoleSchema.nullable(),
  audienceName: z.string().nullable(),
  talk: PersonGrantSummarySchema,
  inviteExpiresAt: TimestampSchema.nullable(),
});
export type PersonRow = z.infer<typeof PersonRowSchema>;

export const PeopleListRequestSchema = z.strictObject({ subjectId: UuidSchema });
export type PeopleListRequest = z.infer<typeof PeopleListRequestSchema>;

export const PeopleListResponseSchema = z.strictObject({
  subjectId: UuidSchema,
  items: z.array(PersonRowSchema),
  audiences: z.array(AudienceSummarySchema),
  requestId: UuidSchema,
});
export type PeopleListResponse = z.infer<typeof PeopleListResponseSchema>;

export const StopTalkRequestSchema = z.strictObject({
  subjectId: UuidSchema,
  membershipId: UuidSchema,
});
export type StopTalkRequest = z.infer<typeof StopTalkRequestSchema>;

/** The caller leaves a memorial they were invited to (mission X5). Stewards cannot leave this way. */
export const LeaveMemorialRequestSchema = z.strictObject({ subjectId: UuidSchema });
export type LeaveMemorialRequest = z.infer<typeof LeaveMemorialRequestSchema>;
export const LeaveMemorialResponseSchema = z.strictObject({ subjectId: UuidSchema, seatsLeft: z.number().int().nonnegative(), requestId: z.string() });
export type LeaveMemorialResponse = z.infer<typeof LeaveMemorialResponseSchema>;

export const RemoveFromMemorialRequestSchema = z.strictObject({
  subjectId: UuidSchema,
  membershipId: UuidSchema,
});
export type RemoveFromMemorialRequest = z.infer<typeof RemoveFromMemorialRequestSchema>;

export const ListenerGateRequestSchema = z.strictObject({ subjectId: UuidSchema });
export type ListenerGateRequest = z.infer<typeof ListenerGateRequestSchema>;

export const ListenerGateResponseSchema = z.strictObject({
  subjectId: UuidSchema,
  needsDisclosure: z.boolean(),
  disclosureVersion: z.string().min(1),
  voiceActive: z.boolean(),
  requestId: UuidSchema,
});
export type ListenerGateResponse = z.infer<typeof ListenerGateResponseSchema>;

export const RecordListenerDisclosureRequestSchema = z.strictObject({
  subjectId: UuidSchema,
  confirmAdult: z.literal(true),
  disclosureVersion: z.literal(LISTENER_DISCLOSURE_VERSION),
});
export type RecordListenerDisclosureRequest = z.infer<typeof RecordListenerDisclosureRequestSchema>;

export const TalkRevokeActions = ["MEMORIAL_TEXT", "MEMORIAL_VOICE"] as const;
export const TalkRevokeActionSchema = z.enum(TalkRevokeActions);
export type TalkRevokeAction = z.infer<typeof TalkRevokeActionSchema>;
export type TalkGrantAction = z.infer<typeof GrantActionSchema> & TalkRevokeAction;