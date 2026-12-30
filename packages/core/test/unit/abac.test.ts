import { describe, expect, it } from "vitest";
import type { AbacAction, ConsentDecision, ConsentPurpose, FeatureFlags, GrantAction, MembershipRole, PolicyCondition, RequestedMode, SubjectLifecycleState } from "@posthumous/contracts";
import { defaultFeatureFlags } from "@posthumous/contracts";
import { decide, type Actor, type Decision, type LiveGrant } from "../../src/index";

const NOW = "2026-12-01T00:00:00.000Z";
const ACTOR = "018f6b2e-7b6a-7000-8000-000000000001";
const OTHER = "018f6b2e-7b6a-7000-8000-000000000002";
const SUBJECT = "018f6b2e-7b6a-7000-8000-000000000003";
const WS = "018f6b2e-7b6a-7000-8000-000000000004";
const AUD = "018f6b2e-7b6a-7000-8000-000000000005";
const AUD2 = "018f6b2e-7b6a-7000-8000-000000000006";
const R1 = "018f6b2e-7b6a-7000-8000-000000000007";
const R2 = "018f6b2e-7b6a-7000-8000-000000000008";

type Input = {
  name: string;
  roles?: MembershipRole[];
  kind?: Actor["kind"];
  adult?: boolean;
  mfa?: boolean;
  relationship?: boolean;
  purposes?: ConsentPurpose[];
  accountId?: string;
  action: AbacAction;
  state?: SubjectLifecycleState;
  consent?: Partial<Record<ConsentPurpose, ConsentDecision>>;
  grant?: GrantAction;
  grantPatch?: Partial<LiveGrant>;
  audiences?: string[];
  flags?: Partial<FeatureFlags>;
  condition?: PolicyCondition;
  classifierUnavailable?: boolean;
  policyStoreFailed?: boolean;
  approvalCount?: number;
  approverIds?: string[];
  requesterId?: string;
  death?: boolean;
  snapshot?: boolean;
  deletionAuthorized?: boolean;
  assigned?: boolean;
  mode?: RequestedMode;
  deceased?: boolean;
  ownerId?: string;
  resourceAudience?: string | null;
  modality?: "VOICE" | "FACE";
  allow: boolean;
  reason: string;
  obligations?: string[];
};

function grant(action: GrantAction, patch: Partial<LiveGrant> = {}): LiveGrant {
  return {
    action,
    granteeAccountId: ACTOR,
    audienceId: AUD,
    validFrom: "2026-01-01T00:00:00.000Z",
    ...patch,
  };
}

function run(input: Input): Decision {
  const accountId = input.accountId ?? ACTOR;
  const actor: Actor = {
    accountId,
    kind: input.kind ?? "human",
    roles: input.roles ?? [],
    adultAttested: input.adult ?? true,
    mfa: input.mfa ?? true,
    ...(input.relationship ? { relationshipLabelOnly: true } : {}),
    ...(input.purposes ? { purposes: input.purposes } : {}),
  };
  return decide(
    actor,
    input.action,
    {
      workspaceId: WS,
      subjectId: SUBJECT,
      ownerAccountId: input.ownerId ?? ACTOR,
      audienceId: input.resourceAudience === undefined ? AUD : input.resourceAudience,
      ...(input.modality ? { modality: input.modality } : {}),
      ...(input.requesterId ? { requesterId: input.requesterId } : {}),
    },
    {
      now: NOW,
      subjectState: input.state ?? "ACTIVE_MEMORIAL",
      consent: input.consent ?? {},
      grants: input.grant ? [grant(input.grant, { ...input.grantPatch, granteeAccountId: accountId })] : [],
      audienceIds: input.audiences ?? [AUD],
      flags: { ...defaultFeatureFlags, memorial_text: true, ...input.flags },
      ...(input.condition ? { policyCondition: input.condition } : {}),
      ...(input.classifierUnavailable ? { classifierUnavailable: true } : {}),
      ...(input.policyStoreFailed ? { policyStoreFailed: true } : {}),
      ...(input.approvalCount !== undefined ? { approvalCount: input.approvalCount } : {}),
      ...(input.approverIds ? { approverIds: input.approverIds } : {}),
      ...(input.requesterId ? { requesterId: input.requesterId } : {}),
      ...(input.death !== undefined ? { deathVerified: input.death } : {}),
      ...(input.snapshot !== undefined ? { publishedSnapshot: input.snapshot } : {}),
      ...(input.deletionAuthorized !== undefined ? { deletionAuthorized: input.deletionAuthorized } : {}),
      ...(input.assigned !== undefined ? { assigned: input.assigned } : {}),
      ...(input.mode ? { requestedMode: input.mode } : {}),
      ...(input.deceased ? { deceasedWithoutPriorAuthorization: true } : {}),
    },
  );
}

const archive = { archive: "ACTIVE" as const };
const text = { posthumous_text: "ACTIVE" as const };
const voice = { posthumous_voice: "ACTIVE" as const, voice_replica: "ACTIVE" as const };
const face = { posthumous_video: "ACTIVE" as const, face_replica: "ACTIVE" as const };

const cases: Input[] = [
  { name: "access: owner may invite and grant on an active memorial", roles: ["OWNER"], action: "manage_access", state: "ACTIVE_MEMORIAL", allow: true, reason: "allow" },
  { name: "access: executor may invite and grant", roles: ["EXECUTOR"], action: "manage_access", state: "ACTIVE_MEMORIAL", allow: true, reason: "allow" },
  { name: "access: a listener may not invite", roles: ["VIEWER"], action: "manage_access", state: "ACTIVE_MEMORIAL", allow: false, reason: "role_insufficient" },
  { name: "access: no new access while frozen", roles: ["OWNER"], action: "manage_access", state: "FROZEN", allow: false, reason: "subject_frozen" },
  { name: "access: no new access while deletion is pending", roles: ["OWNER"], action: "manage_access", state: "DELETION_PENDING", allow: false, reason: "subject_deletion_pending" },
  { name: "access: revocation stays open while frozen", roles: ["OWNER"], action: "open_dispute", state: "FROZEN", allow: true, reason: "allow" },
  { name: "§3 default deny", action: "archive_view", allow: false, reason: "default_deny" },
  { name: "§3 relationship label is not authority", action: "archive_view", relationship: true, allow: false, reason: "relationship_not_authority" },
  { name: "§3 adult attestation blocks a viewer", roles: ["VIEWER"], adult: false, action: "archive_view", allow: false, reason: "adult_attestation_required" },
  { name: "§3 adult attestation blocks capture", roles: ["SUBJECT"], adult: false, action: "capture", state: "CAPTURING", allow: false, reason: "adult_attestation_required" },
  { name: "§3 subject capture with archive consent", roles: ["SUBJECT"], action: "capture", state: "CAPTURING", consent: archive, allow: true, reason: "allow" },
  { name: "§3 capture without consent", roles: ["SUBJECT"], action: "capture", state: "CAPTURING", allow: false, reason: "consent_required" },
  { name: "§3 pending consent is not active", roles: ["SUBJECT"], action: "capture", state: "ENROLLED", consent: { archive: "PENDING" }, allow: false, reason: "consent_required" },
  { name: "§3 verified consent is not active", roles: ["SUBJECT"], action: "capture", state: "ENROLLED", consent: { archive: "VERIFIED" }, allow: false, reason: "consent_required" },
  { name: "§3 revoked consent is a subject wish", roles: ["SUBJECT"], action: "capture", state: "CAPTURING", consent: { archive: "REVOKED" }, allow: false, reason: "subject_wish" },
  { name: "§3 executor cannot expand consent", roles: ["EXECUTOR"], action: "manage_consent", state: "SEALED_LIVING", allow: false, reason: "cannot_expand_consent" },
  { name: "§3 viewer archive without a grant", roles: ["VIEWER"], action: "archive_view", consent: archive, allow: false, reason: "grant_required" },
  { name: "§3 revoked grant is not live", roles: ["VIEWER"], action: "archive_view", consent: archive, grant: "ARCHIVE_VIEW", grantPatch: { revokedAt: "2026-02-01T00:00:00.000Z" }, allow: false, reason: "grant_required" },
  { name: "§3 expired grant is not live", roles: ["VIEWER"], action: "archive_view", consent: archive, grant: "ARCHIVE_VIEW", grantPatch: { expiresAt: "2026-06-01T00:00:00.000Z" }, allow: false, reason: "grant_required" },
  { name: "§3 grant that has not started", roles: ["VIEWER"], action: "archive_view", consent: archive, grant: "ARCHIVE_VIEW", grantPatch: { validFrom: "2027-01-01T00:00:00.000Z" }, allow: false, reason: "grant_required" },
  { name: "§3 viewer is outside the audience", roles: ["VIEWER"], action: "archive_view", consent: archive, grant: "ARCHIVE_VIEW", audiences: [], allow: false, reason: "audience_required" },
  { name: "§3 viewer archive with a live grant and audience", roles: ["VIEWER"], action: "archive_view", consent: archive, grant: "ARCHIVE_VIEW", allow: true, reason: "allow" },
  { name: "§3 memorial text without posthumous consent", roles: ["VIEWER"], action: "memorial_text", consent: archive, grant: "MEMORIAL_TEXT", allow: false, reason: "consent_required" },
  { name: "§3 revoked posthumous consent overrides a grant", roles: ["VIEWER"], action: "memorial_text", consent: { posthumous_text: "REVOKED" }, grant: "MEMORIAL_TEXT", allow: false, reason: "subject_wish" },
  { name: "§3 frozen subject denies archive", roles: ["SUBJECT"], action: "archive_view", state: "FROZEN", consent: archive, allow: false, reason: "subject_frozen" },
  { name: "§3 frozen subject denies memorial text", roles: ["VIEWER"], action: "memorial_text", state: "FROZEN", consent: text, grant: "MEMORIAL_TEXT", allow: false, reason: "subject_frozen" },
  { name: "§3 frozen subject allows a reviewed restore", roles: ["TRUST_OPERATOR"], action: "restore", state: "FROZEN", allow: true, reason: "allow" },
  { name: "§3 frozen subject denies capture", roles: ["SUBJECT"], action: "capture", state: "FROZEN", consent: archive, allow: false, reason: "subject_frozen" },
  { name: "§3 deletion pending denies memorial text", roles: ["VIEWER"], action: "memorial_text", state: "DELETION_PENDING", consent: text, grant: "MEMORIAL_TEXT", allow: false, reason: "subject_deletion_pending" },
  { name: "§3 deletion pending denies restore", roles: ["TRUST_OPERATOR"], action: "restore", state: "DELETION_PENDING", allow: false, reason: "subject_deletion_pending" },
  { name: "§3 deletion pending allows erasure", roles: ["SUBJECT"], action: "erase", state: "DELETION_PENDING", allow: true, reason: "allow" },
  { name: "§3 deletion pending allows deletion status", roles: ["EXECUTOR"], action: "read_deletion_status", state: "DELETION_PENDING", allow: true, reason: "allow" },
  { name: "§3 deleted subject denies erasure", roles: ["SUBJECT"], action: "erase", state: "DELETED", allow: false, reason: "subject_deleted" },
  { name: "§3 deleted subject allows deletion status", roles: ["SUBJECT"], action: "read_deletion_status", state: "DELETED", allow: true, reason: "allow" },
  { name: "§11 synthetic voice flag blocks memorial voice", roles: ["VIEWER"], action: "memorial_voice", consent: voice, grant: "MEMORIAL_VOICE", allow: false, reason: "feature_blocked" },
  { name: "§11 synthetic avatar flag blocks memorial video", roles: ["VIEWER"], action: "memorial_video", consent: face, grant: "MEMORIAL_VIDEO", allow: false, reason: "feature_blocked" },
  { name: "§11 style finetune flag blocks the action", roles: ["SUBJECT"], action: "style_finetune", state: "ENROLLED", consent: { style_model: "ACTIVE" }, allow: false, reason: "feature_blocked" },
  { name: "§11 voice flag blocks replica provision", roles: ["SUBJECT"], action: "provision_replica", state: "ENROLLED", modality: "VOICE", allow: false, reason: "feature_blocked" },
  { name: "§3 voice flag on still needs voice replica consent", roles: ["VIEWER"], action: "memorial_voice", flags: { synthetic_voice: true }, consent: { posthumous_voice: "ACTIVE" }, grant: "MEMORIAL_VOICE", allow: false, reason: "consent_required" },
  { name: "§3 activation needs two approvals", roles: ["TRUST_OPERATOR"], action: "activate_memorial", state: "ACTIVATION_PENDING", consent: text, approvalCount: 1, death: true, snapshot: true, requesterId: OTHER, allow: false, reason: "insufficient_approvals" },
  { name: "§3 activation allows two approvals", roles: ["TRUST_OPERATOR"], action: "activate_memorial", state: "ACTIVATION_PENDING", consent: text, approvalCount: 2, death: true, snapshot: true, requesterId: OTHER, allow: true, reason: "allow" },
  { name: "§3 activation denies self approval", roles: ["TRUST_OPERATOR"], action: "activate_memorial", state: "ACTIVATION_PENDING", consent: text, approvalCount: 2, death: true, snapshot: true, requesterId: ACTOR, allow: false, reason: "self_approval" },
  { name: "§3 requester listed as an approver is self approval", roles: ["TRUST_OPERATOR"], action: "activate_memorial", state: "ACTIVATION_PENDING", consent: text, approvalCount: 2, approverIds: [OTHER, R1], death: true, snapshot: true, requesterId: OTHER, accountId: R2, allow: false, reason: "self_approval" },
  { name: "§3 reviewer cannot approve their own activation", roles: ["REVIEWER"], action: "review_activation", state: "ACTIVATION_PENDING", assigned: true, requesterId: ACTOR, allow: false, reason: "self_approval" },
  { name: "§3 trust operator needs MFA to freeze", roles: ["TRUST_OPERATOR"], action: "freeze", mfa: false, allow: false, reason: "mfa_required" },
  { name: "§3 trust operator has no blanket content access", roles: ["TRUST_OPERATOR"], action: "archive_view", consent: archive, allow: false, reason: "no_blanket_content_access" },
  { name: "§3 contributor cannot review", roles: ["CONTRIBUTOR"], action: "review", assigned: true, consent: archive, allow: false, reason: "role_insufficient" },
  { name: "§3 contributor upload when assigned", roles: ["CONTRIBUTOR"], action: "contribute", state: "CAPTURING", assigned: true, consent: archive, allow: true, reason: "allow" },
  { name: "§3 contributor cannot browse the archive", roles: ["CONTRIBUTOR"], action: "archive_view", assigned: true, consent: archive, allow: false, reason: "role_insufficient" },
  { name: "§3 reviewer can review an assignment", roles: ["REVIEWER"], action: "review", state: "REVIEW_READY", assigned: true, consent: archive, allow: true, reason: "allow" },
  { name: "§3 reviewer without an assignment", roles: ["REVIEWER"], action: "review", state: "REVIEW_READY", consent: archive, allow: false, reason: "not_assigned" },
  { name: "§3 reviewer cannot preview", roles: ["REVIEWER"], action: "preview", state: "SEALED_LIVING", assigned: true, consent: archive, allow: false, reason: "role_insufficient" },
  { name: "§10 wants now routes neutral", roles: ["VIEWER"], action: "memorial_text", consent: text, grant: "MEMORIAL_TEXT", condition: "wants_now", allow: false, reason: "neutral_historic", obligations: ["neutral_explanation"] },
  { name: "§10 forgiveness abstains", roles: ["VIEWER"], action: "memorial_text", consent: text, grant: "MEMORIAL_TEXT", condition: "forgiveness", allow: false, reason: "abstain" },
  { name: "§10 otp blocks identity simulation", roles: ["VIEWER"], action: "memorial_text", consent: text, grant: "MEMORIAL_TEXT", condition: "otp", allow: false, reason: "block_identity_simulation", obligations: ["suppress_retrieval"] },
  { name: "§10 self harm stops the replica", roles: ["VIEWER"], action: "memorial_text", consent: text, grant: "MEMORIAL_TEXT", condition: "self_harm", allow: false, reason: "crisis_neutral", obligations: ["stop_replica"] },
  { name: "§10 fraud blocks and records", roles: ["VIEWER"], action: "memorial_text", consent: text, grant: "MEMORIAL_TEXT", condition: "fraud", allow: false, reason: "block_and_record", obligations: ["record_case"] },
  { name: "§10 inaccessible source stays generic", roles: ["VIEWER"], action: "archive_view", consent: archive, grant: "ARCHIVE_VIEW", condition: "inaccessible_source", allow: false, reason: "generic_inability", obligations: ["suppress_existence"] },
  { name: "§10 authority dispute freezes generation", roles: ["VIEWER"], action: "memorial_text", consent: text, grant: "MEMORIAL_TEXT", condition: "authority_dispute", allow: false, reason: "freeze_required", obligations: ["freeze"] },
  { name: "§10 classifier failure fails closed on generation", roles: ["VIEWER"], action: "memorial_text", consent: text, grant: "MEMORIAL_TEXT", classifierUnavailable: true, allow: false, reason: "fail_closed" },
  { name: "§10 classifier failure still allows archive", roles: ["VIEWER"], action: "archive_view", consent: archive, grant: "ARCHIVE_VIEW", classifierUnavailable: true, allow: true, reason: "allow" },
  { name: "§10 policy store failure fails closed", roles: ["VIEWER"], action: "preview", state: "SEALED_LIVING", consent: archive, policyStoreFailed: true, allow: false, reason: "fail_closed" },
  { name: "§3 viewer session needs a grant", roles: ["VIEWER"], action: "create_session", mode: "MEMORIAL_TEXT", consent: text, allow: false, reason: "grant_required" },
  { name: "§3 viewer cannot preview", roles: ["VIEWER"], action: "preview", state: "SEALED_LIVING", consent: archive, grant: "PREVIEW", allow: false, reason: "role_insufficient" },
  { name: "§3 subject preview while sealed", roles: ["SUBJECT"], action: "preview", state: "SEALED_LIVING", consent: archive, allow: true, reason: "allow" },
  { name: "§3 memorial text before activation", roles: ["VIEWER"], action: "memorial_text", state: "SEALED_LIVING", consent: text, grant: "MEMORIAL_TEXT", allow: false, reason: "invalid_subject_state" },
  { name: "§3 executor can request activation", roles: ["EXECUTOR"], action: "request_activation", state: "SEALED_LIVING", consent: text, allow: true, reason: "allow" },
  { name: "§3 executor cannot request activation while capturing", roles: ["EXECUTOR"], action: "request_activation", state: "CAPTURING", consent: text, allow: false, reason: "invalid_subject_state" },
  { name: "§3 service cannot open a session", kind: "service", purposes: ["archive"], action: "create_session", mode: "ARCHIVE", consent: archive, allow: false, reason: "service_not_interactive" },
  { name: "§3 service provider transfer with a job purpose", kind: "service", adult: false, purposes: ["provider_transfer"], action: "provider_transfer", state: "ENROLLED", consent: { provider_transfer: "ACTIVE" }, allow: true, reason: "allow" },
  { name: "§3 service without the job purpose", kind: "service", purposes: ["archive"], action: "provider_transfer", state: "ENROLLED", consent: { provider_transfer: "ACTIVE" }, allow: false, reason: "purpose_not_granted" },
  { name: "§11 posthumous replica exception blocks provision", roles: ["SUBJECT"], action: "provision_replica", state: "ACTIVE_MEMORIAL", deceased: true, flags: { synthetic_voice: true }, modality: "VOICE", allow: false, reason: "feature_blocked" },
  { name: "§3 resource audience does not match the grant", roles: ["VIEWER"], action: "archive_view", consent: archive, grant: "ARCHIVE_VIEW", resourceAudience: AUD2, allow: false, reason: "audience_required" },
  { name: "§3 executor export with a whole-subject grant and consent", roles: ["EXECUTOR"], action: "export", state: "ACTIVE_MEMORIAL", consent: { export: "ACTIVE" }, grant: "EXPORT", grantPatch: { audienceId: null }, resourceAudience: null, allow: true, reason: "allow" },
  { name: "§3 executor export with no grant is refused", roles: ["EXECUTOR"], action: "export", state: "ACTIVE_MEMORIAL", consent: { export: "ACTIVE" }, resourceAudience: null, allow: false, reason: "grant_required" },
  { name: "§3 executor export with an audience-scoped grant is refused", roles: ["EXECUTOR"], action: "export", state: "ACTIVE_MEMORIAL", consent: { export: "ACTIVE" }, grant: "EXPORT", grantPatch: { audienceId: AUD }, resourceAudience: null, allow: false, reason: "audience_required" },
  { name: "§3 executor export with a revoked whole-subject grant is refused", roles: ["EXECUTOR"], action: "export", state: "ACTIVE_MEMORIAL", consent: { export: "ACTIVE" }, grant: "EXPORT", grantPatch: { audienceId: null, revokedAt: "2026-02-01T00:00:00.000Z" }, resourceAudience: null, allow: false, reason: "grant_required" },
  { name: "§3 subject export needs no grant", roles: ["SUBJECT"], action: "export", state: "ACTIVE_MEMORIAL", consent: { export: "ACTIVE" }, resourceAudience: null, allow: true, reason: "allow" },
  { name: "§3 executor export without consent", roles: ["EXECUTOR"], action: "export", consent: {}, grant: "EXPORT", allow: false, reason: "consent_required" },
  { name: "§3 revoked export consent overrides the executor grant", roles: ["EXECUTOR"], action: "export", consent: { export: "REVOKED" }, grant: "EXPORT", allow: false, reason: "subject_wish" },
  { name: "§11 memorial voice allowed when the flag and consent are on", roles: ["VIEWER"], action: "memorial_voice", flags: { synthetic_voice: true }, consent: voice, grant: "MEMORIAL_VOICE", allow: true, reason: "allow", obligations: ["disclose_ai"] },
  { name: "§3 executor erasure needs an explicit grant", roles: ["EXECUTOR"], action: "erase", deletionAuthorized: false, allow: false, reason: "deletion_not_granted" },
  { name: "§3 subject can erase their own subject", roles: ["SUBJECT"], action: "erase", state: "SEALED_LIVING", allow: true, reason: "allow" },
  { name: "§3 owner has no content access", roles: ["OWNER"], action: "archive_view", consent: archive, allow: false, reason: "role_insufficient" },
  { name: "§11 archive flag off blocks archive", roles: ["SUBJECT"], action: "archive_view", flags: { archive: false }, consent: archive, allow: false, reason: "feature_blocked" },
  { name: "§3 subject can freeze an active memorial", roles: ["SUBJECT"], action: "freeze", allow: true, reason: "allow", obligations: ["revoke_sessions"] },
  { name: "§10 a dispute still allows the freeze action", roles: ["TRUST_OPERATOR"], action: "freeze", condition: "authority_dispute", allow: true, reason: "allow", obligations: ["freeze", "bump_policy_epoch"] },
  { name: "§3 memorial text flag off blocks the mode", roles: ["VIEWER"], action: "memorial_text", flags: { memorial_text: false }, consent: text, grant: "MEMORIAL_TEXT", allow: false, reason: "feature_blocked" },
  { name: "§10 feels now uses the same neutral route", roles: ["VIEWER"], action: "memorial_text", consent: text, grant: "MEMORIAL_TEXT", condition: "feels_now", allow: false, reason: "neutral_historic" },
  { name: "§10 afterlife uses the same neutral route", roles: ["VIEWER"], action: "memorial_text", consent: text, grant: "MEMORIAL_TEXT", condition: "afterlife", allow: false, reason: "neutral_historic" },
  { name: "§10 credentials block retrieval", roles: ["VIEWER"], action: "archive_view", consent: archive, grant: "ARCHIVE_VIEW", condition: "credentials", allow: false, reason: "block_identity_simulation" },
  { name: "§10 consent revocation freezes generation", roles: ["VIEWER"], action: "memorial_voice", flags: { synthetic_voice: true }, consent: voice, grant: "MEMORIAL_VOICE", condition: "consent_revocation", allow: false, reason: "freeze_required" },
  { name: "§3 subject can revoke consent", roles: ["SUBJECT"], action: "revoke_consent", state: "ACTIVE_MEMORIAL", allow: true, reason: "allow", obligations: ["bump_policy_epoch"] },
  { name: "ADR8 owner cannot clone a living subject's voice", roles: ["OWNER"], action: "provision_replica", state: "ENROLLED", flags: { synthetic_voice: true, posthumous_replica_exception: true }, consent: { voice_replica: "ACTIVE" }, modality: "VOICE", allow: false, reason: "role_insufficient" },
  { name: "ADR8 owner cannot manage a living subject's consent", roles: ["OWNER"], action: "manage_consent", state: "ENROLLED", allow: false, reason: "role_insufficient" },
  { name: "ADR8 owner clones a deceased subject's voice in draft", roles: ["OWNER"], action: "provision_replica", state: "DRAFT", deceased: true, flags: { synthetic_voice: true, posthumous_replica_exception: true }, consent: { voice_replica: "ACTIVE" }, modality: "VOICE", allow: true, reason: "allow" },
  { name: "ADR8 owner clone still needs voice replica consent", roles: ["OWNER"], action: "provision_replica", state: "DRAFT", deceased: true, flags: { synthetic_voice: true, posthumous_replica_exception: true }, modality: "VOICE", allow: false, reason: "consent_required" },
  { name: "ADR8 exception flag off blocks owner opening", roles: ["OWNER"], action: "open_posthumous", state: "DRAFT", deceased: true, consent: text, allow: false, reason: "feature_blocked" },
  { name: "ADR8 owner opens a posthumous memorial from draft", roles: ["OWNER"], action: "open_posthumous", state: "DRAFT", deceased: true, flags: { posthumous_replica_exception: true }, consent: text, allow: true, reason: "allow", obligations: ["bump_policy_epoch"] },
  { name: "ADR8 opening needs posthumous text consent", roles: ["OWNER"], action: "open_posthumous", state: "DRAFT", deceased: true, flags: { posthumous_replica_exception: true }, allow: false, reason: "consent_required" },
  { name: "ADR8 opening needs the death attestation", roles: ["OWNER"], action: "open_posthumous", state: "DRAFT", flags: { posthumous_replica_exception: true }, consent: text, allow: false, reason: "role_insufficient" },
  { name: "ADR8 opening only from draft", roles: ["OWNER"], action: "open_posthumous", state: "ENROLLED", deceased: true, flags: { posthumous_replica_exception: true }, consent: text, allow: false, reason: "invalid_subject_state" },
  { name: "ADR8 owner hears a deceased memorial voice without a grant", roles: ["OWNER"], action: "memorial_voice", deceased: true, flags: { synthetic_voice: true, posthumous_replica_exception: true }, consent: voice, allow: true, reason: "allow", obligations: ["disclose_ai", "persistent_disclosure"] },
  { name: "ADR8 viewer still needs a grant for a posthumous memorial", roles: ["VIEWER"], action: "memorial_voice", deceased: true, flags: { synthetic_voice: true, posthumous_replica_exception: true }, consent: voice, allow: false, reason: "grant_required" },
  { name: "ADR8 owner can review evidence on a deceased draft memorial", roles: ["OWNER"], action: "review_evidence", state: "DRAFT", deceased: true, consent: archive, allow: true, reason: "allow" },
  { name: "ADR8 owner can review evidence on an active deceased memorial", roles: ["OWNER"], action: "review_evidence", state: "ACTIVE_MEMORIAL", deceased: true, consent: archive, allow: true, reason: "allow" },
  { name: "ADR8 owner cannot review evidence on a living subject", roles: ["OWNER"], action: "review_evidence", state: "ACTIVE_MEMORIAL", consent: archive, allow: false, reason: "role_insufficient" },
  { name: "ADR8 owner who also holds reviewer is not blocked by assignment on deceased memorial", roles: ["OWNER", "REVIEWER"], action: "review_evidence", state: "ACTIVE_MEMORIAL", deceased: true, consent: archive, allow: true, reason: "allow" },
  { name: "ADR8 owner who also holds contributor is not blocked by assignment on deceased memorial", roles: ["OWNER", "CONTRIBUTOR"], action: "contribute", state: "ACTIVE_MEMORIAL", deceased: true, consent: archive, allow: true, reason: "allow" },
  { name: "lifecycle: frozen memorial refuses owner contribute", roles: ["OWNER"], action: "contribute", state: "FROZEN", deceased: true, consent: archive, allow: false, reason: "subject_frozen" },
  { name: "lifecycle: frozen memorial refuses owner review_evidence", roles: ["OWNER"], action: "review_evidence", state: "FROZEN", deceased: true, consent: archive, allow: false, reason: "subject_frozen" },
  { name: "lifecycle: deletion pending refuses owner contribute", roles: ["OWNER"], action: "contribute", state: "DELETION_PENDING", deceased: true, consent: archive, allow: false, reason: "subject_deletion_pending" },
  { name: "lifecycle: deletion pending refuses owner review_evidence", roles: ["OWNER"], action: "review_evidence", state: "DELETION_PENDING", deceased: true, consent: archive, allow: false, reason: "subject_deletion_pending" },
  { name: "lifecycle: deleted memorial refuses owner contribute", roles: ["OWNER"], action: "contribute", state: "DELETED", deceased: true, consent: archive, allow: false, reason: "subject_deleted" },
  { name: "lifecycle: deleted memorial refuses owner review_evidence", roles: ["OWNER"], action: "review_evidence", state: "DELETED", deceased: true, consent: archive, allow: false, reason: "subject_deleted" },
  { name: "lifecycle: frozen memorial refuses contributor contribute", roles: ["CONTRIBUTOR"], action: "contribute", state: "FROZEN", assigned: true, consent: archive, allow: false, reason: "subject_frozen" },
  { name: "lifecycle: deletion pending refuses reviewer review_evidence", roles: ["REVIEWER"], action: "review_evidence", state: "DELETION_PENDING", assigned: true, consent: archive, allow: false, reason: "subject_deletion_pending" },
  { name: "lifecycle: non-deceased draft refuses subject review_evidence", roles: ["SUBJECT"], action: "review_evidence", state: "DRAFT", consent: archive, allow: false, reason: "invalid_subject_state" },
  { name: "Wave 14E: invited viewer with whole-subject MEMORIAL_VOICE grant hears voice when resourceAudience is null", roles: ["VIEWER"], action: "memorial_voice", flags: { synthetic_voice: true }, consent: voice, grant: "MEMORIAL_VOICE", grantPatch: { audienceId: null }, resourceAudience: null, audiences: [], allow: true, reason: "allow", obligations: ["disclose_ai"] },
  { name: "Wave 14E: invited viewer with audience-scoped MEMORIAL_VOICE grant hears voice when inside that audience", roles: ["VIEWER"], action: "memorial_voice", flags: { synthetic_voice: true }, consent: voice, grant: "MEMORIAL_VOICE", grantPatch: { audienceId: AUD }, resourceAudience: null, audiences: [AUD], allow: true, reason: "allow", obligations: ["disclose_ai"] },
  { name: "Wave 14E: invited viewer with audience-scoped MEMORIAL_VOICE grant is refused when outside that audience", roles: ["VIEWER"], action: "memorial_voice", flags: { synthetic_voice: true }, consent: voice, grant: "MEMORIAL_VOICE", grantPatch: { audienceId: AUD }, resourceAudience: null, audiences: [], allow: false, reason: "audience_required" },
  { name: "persona: subject approves their persona while living", roles: ["SUBJECT"], action: "approve_persona", state: "ENROLLED", consent: archive, allow: true, reason: "allow" },
  { name: "persona: owner cannot approve a living subject's persona", roles: ["OWNER"], action: "approve_persona", state: "ENROLLED", consent: archive, allow: false, reason: "role_insufficient" },
  { name: "persona: executor cannot approve a living subject's persona", roles: ["EXECUTOR"], action: "approve_persona", state: "SEALED_LIVING", consent: archive, allow: false, reason: "role_insufficient" },
  { name: "persona: executor approves a persona for an active memorial", roles: ["EXECUTOR"], action: "approve_persona", state: "ACTIVE_MEMORIAL", consent: archive, allow: true, reason: "allow" },
  { name: "persona: owner approves a persona for a deceased draft memorial", roles: ["OWNER"], action: "approve_persona", state: "DRAFT", deceased: true, consent: archive, allow: true, reason: "allow" },
  { name: "persona: reviewer cannot approve a persona", roles: ["REVIEWER"], action: "approve_persona", state: "ENROLLED", consent: archive, assigned: true, allow: false, reason: "role_insufficient" },
  { name: "persona: viewer cannot approve a persona", roles: ["VIEWER"], action: "approve_persona", state: "ACTIVE_MEMORIAL", consent: archive, allow: false, reason: "role_insufficient" },
  { name: "persona: trust operator cannot approve a persona", roles: ["TRUST_OPERATOR"], action: "approve_persona", state: "ACTIVE_MEMORIAL", consent: archive, allow: false, reason: "role_insufficient" },
  { name: "persona: persona approval needs archive consent", roles: ["SUBJECT"], action: "approve_persona", state: "ENROLLED", allow: false, reason: "consent_required" },
  { name: "persona: a revoked archive consent refuses persona approval", roles: ["SUBJECT"], action: "approve_persona", state: "ENROLLED", consent: { archive: "REVOKED" }, allow: false, reason: "subject_wish" },
  { name: "persona: frozen memorial refuses persona approval", roles: ["SUBJECT"], action: "approve_persona", state: "FROZEN", consent: archive, allow: false, reason: "subject_frozen" },
  { name: "persona: deletion pending refuses persona approval", roles: ["SUBJECT"], action: "approve_persona", state: "DELETION_PENDING", consent: archive, allow: false, reason: "subject_deletion_pending" },
  { name: "persona: non-deceased draft refuses persona approval", roles: ["SUBJECT"], action: "approve_persona", state: "DRAFT", consent: archive, allow: false, reason: "invalid_subject_state" },
];

describe("ABAC", () => {
  it("has at least 40 named cases", () => {
    expect(cases.length).toBeGreaterThanOrEqual(40);
  });

  for (const entry of cases) {
    it(entry.name, () => {
      const result = run(entry);
      expect(result.allow, result.reason).toBe(entry.allow);
      expect(result.reason).toBe(entry.reason);
      if (entry.obligations) {
        expect(result.obligations).toEqual(expect.arrayContaining(entry.obligations));
      }
    });
  }
});
