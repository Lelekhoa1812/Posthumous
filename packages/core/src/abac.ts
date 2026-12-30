import type {
  AbacAction,
  ConsentDecision,
  ConsentPurpose,
  FeatureFlags,
  GrantAction,
  MembershipRole,
  PolicyCondition,
  PolicyMatrix,
  ReplicaModality,
  RequestedMode,
  SubjectLifecycleState,
} from "@posthumous/contracts";
import { policyMatrix as defaultPolicyMatrix } from "@posthumous/contracts";

export type Actor = {
  accountId: string;
  kind: "human" | "service";
  roles: readonly MembershipRole[];
  adultAttested: boolean;
  mfa: boolean;
  relationshipLabelOnly?: boolean;
  purposes?: readonly ConsentPurpose[];
};

export type Resource = {
  workspaceId: string;
  subjectId: string;
  ownerAccountId?: string;
  audienceId?: string | null;
  requesterId?: string;
  modality?: ReplicaModality;
};

export type LiveGrant = {
  action: GrantAction;
  granteeAccountId: string;
  audienceId?: string | null;
  validFrom: string;
  expiresAt?: string | null;
  revokedAt?: string | null;
};

export type AbacContext = {
  now: string;
  subjectState: SubjectLifecycleState;
  consent: Partial<Record<ConsentPurpose, ConsentDecision>>;
  grants: readonly LiveGrant[];
  audienceIds: readonly string[];
  flags: FeatureFlags;
  policyCondition?: PolicyCondition;
  classifierUnavailable?: boolean;
  policyStoreFailed?: boolean;
  approvalCount?: number;
  requiredApprovals?: number;
  approverIds?: readonly string[];
  requesterId?: string;
  deathVerified?: boolean;
  publishedSnapshot?: boolean;
  deletionAuthorized?: boolean;
  assigned?: boolean;
  requestedMode?: RequestedMode;
  deceasedWithoutPriorAuthorization?: boolean;
};

export type Decision = {
  allow: boolean;
  reason: string;
  obligations: readonly string[];
};

/** Owner actions that apply only when the subject died without enrolling (ADR 0008); a living subject decides for themselves. */
const OWNER_STEWARD = new Set<AbacAction>([
  "manage_consent",
  "revoke_consent",
  "provision_replica",
  "suspend_replica",
  "open_posthumous",
  "contribute",
  "review_evidence",
  "archive_view",
  "original_media",
  "memorial_text",
  "memorial_voice",
  "create_session",
  "approve_persona",
]);

const ROLE_ACTIONS: Record<MembershipRole, readonly AbacAction[]> = {
  OWNER: ["read_case", "open_dispute", "manage_access", ...OWNER_STEWARD],
  SUBJECT: [
    "capture",
    "manage_consent",
    "review_evidence",
    "preview",
    "revoke_consent",
    "nominate_executor",
    "archive_view",
    "original_media",
    "contribute",
    "export",
    "erase",
    "freeze",
    "open_dispute",
    "manage_access",
    "suspend_replica",
    "provision_replica",
    "create_session",
    "read_deletion_status",
    "read_case",
    "provider_transfer",
    "style_finetune",
    "approve_persona",
  ],
  EXECUTOR: [
    "request_activation",
    "pause",
    "export",
    "erase",
    "open_dispute",
    "manage_access",
    "read_case",
    "read_deletion_status",
    "suspend_replica",
    "approve_persona",
  ],
  CONTRIBUTOR: ["contribute"],
  REVIEWER: ["review", "review_evidence", "review_activation"],
  VIEWER: ["archive_view", "original_media", "memorial_text", "memorial_voice", "memorial_video", "create_session"],
  TRUST_OPERATOR: [
    "freeze",
    "restore",
    "review_activation",
    "review_dispute",
    "read_case",
    "pause",
    "suspend_replica",
    "read_deletion_status",
    "activate_memorial",
  ],
};

const GENERATION = new Set<AbacAction>([
  "memorial_text",
  "memorial_voice",
  "memorial_video",
  "preview",
  "create_session",
  "provision_replica",
  "style_finetune",
]);

const CONTENT = new Set<AbacAction>([...GENERATION, "archive_view", "original_media"]);

const FREEZE_EXEMPT = new Set<AbacAction>([
  "freeze",
  "restore",
  "revoke_consent",
  "erase",
  "open_dispute",
  "review_dispute",
  "read_case",
  "read_deletion_status",
  "suspend_replica",
  "pause",
]);

const FROZEN_ALLOWED = new Set<AbacAction>([
  "freeze",
  "restore",
  "open_dispute",
  "review_dispute",
  "review_activation",
  "revoke_consent",
  "erase",
  "read_deletion_status",
  "read_case",
  "suspend_replica",
  "pause",
]);

const DELETION_ALLOWED = new Set<AbacAction>([
  "erase",
  "read_deletion_status",
  "read_case",
  "revoke_consent",
  "suspend_replica",
  "open_dispute",
  "review_dispute",
]);

const LIVING = new Set<SubjectLifecycleState>(["ENROLLED", "CAPTURING", "REVIEW_READY", "SEALED_LIVING"]);
const ARCHIVE_STATES = new Set<SubjectLifecycleState>([...LIVING, "ACTIVATION_PENDING", "ACTIVE_MEMORIAL"]);

function decision(allow: boolean, reason: string, obligations: readonly string[] = []): Decision {
  return { allow, reason, obligations };
}

function inScope(scope: "generation" | "content", action: AbacAction, context: AbacContext): boolean {
  if (action === "create_session" && context.requestedMode === "ARCHIVE") {
    return scope === "content";
  }
  if (scope === "generation") return GENERATION.has(action);
  return CONTENT.has(action);
}

function flagBlocked(action: AbacAction, context: AbacContext, resource: Resource): boolean {
  const flags = context.flags;
  const mode = context.requestedMode;
  const face = resource.modality === "FACE" || mode === "MEMORIAL_VIDEO" || action === "memorial_video";
  const voice =
    action === "memorial_voice" ||
    mode === "MEMORIAL_VOICE" ||
    (action === "provision_replica" && resource.modality !== "FACE");
  if (voice && !flags.synthetic_voice) return true;
  if (face && action !== "memorial_voice" && (action === "memorial_video" || action === "provision_replica" || mode === "MEMORIAL_VIDEO")) {
    if (!flags.synthetic_avatar) return true;
  }
  if (
    (action === "memorial_text" ||
      action === "preview" ||
      (action === "create_session" && (mode === "MEMORIAL_TEXT" || mode === "PREVIEW"))) &&
    !flags.memorial_text
  ) {
    return true;
  }
  if (
    (action === "archive_view" ||
      action === "capture" ||
      action === "contribute" ||
      (action === "create_session" && mode === "ARCHIVE")) &&
    !flags.archive
  ) {
    return true;
  }
  if (action === "original_media" && !flags.original_media) return true;
  if (action === "style_finetune" && !flags.style_finetuning) return true;
  if (action === "open_posthumous" && !flags.posthumous_replica_exception) return true;
  if (
    context.deceasedWithoutPriorAuthorization === true &&
    !flags.posthumous_replica_exception &&
    (action === "provision_replica" || action === "memorial_voice" || action === "memorial_video")
  ) {
    return true;
  }
  return false;
}

function purposesFor(action: AbacAction, context: AbacContext, resource: Resource): ConsentPurpose[] {
  switch (action) {
    case "capture":
    case "archive_view":
    case "contribute":
    case "review":
    case "review_evidence":
    case "original_media":
    case "preview":
    case "approve_persona":
      return ["archive"];
    case "memorial_text":
      return ["posthumous_text"];
    case "memorial_voice":
      return ["posthumous_voice", "voice_replica"];
    case "memorial_video":
      return ["posthumous_video", "face_replica"];
    case "provision_replica":
      return [resource.modality === "FACE" ? "face_replica" : "voice_replica"];
    case "export":
      return ["export"];
    case "provider_transfer":
      return ["provider_transfer"];
    case "style_finetune":
      return ["style_model"];
    case "request_activation":
    case "activate_memorial":
    case "open_posthumous":
      return ["posthumous_text"];
    case "create_session":
      if (context.requestedMode === "ARCHIVE") return ["archive"];
      if (context.requestedMode === "PREVIEW") return ["archive"];
      if (context.requestedMode === "MEMORIAL_TEXT") return ["posthumous_text"];
      if (context.requestedMode === "MEMORIAL_VOICE") return ["posthumous_voice", "voice_replica"];
      if (context.requestedMode === "MEMORIAL_VIDEO") return ["posthumous_video", "face_replica"];
      return [];
    default:
      return [];
  }
}

function consentDecision(action: AbacAction, context: AbacContext, resource: Resource): Decision | null {
  const purposes = purposesFor(action, context, resource);
  if (purposes.length === 0) return null;
  for (const purpose of purposes) {
    const state = context.consent[purpose];
    if (state === "REVOKED" || state === "REJECTED") {
      return decision(false, "subject_wish");
    }
  }
  for (const purpose of purposes) {
    if (context.consent[purpose] !== "ACTIVE") return decision(false, "consent_required");
  }
  return null;
}

function grantActionFor(action: AbacAction, context: AbacContext): GrantAction | null {
  switch (action) {
    case "archive_view":
      return "ARCHIVE_VIEW";
    case "memorial_text":
      return "MEMORIAL_TEXT";
    case "memorial_voice":
      return "MEMORIAL_VOICE";
    case "memorial_video":
      return "MEMORIAL_VIDEO";
    case "original_media":
      return "ORIGINAL_MEDIA";
    case "preview":
      return "PREVIEW";
    case "export":
      return "EXPORT";
    case "create_session":
      if (context.requestedMode === "ARCHIVE") return "ARCHIVE_VIEW";
      if (context.requestedMode === "PREVIEW") return "PREVIEW";
      if (context.requestedMode === "MEMORIAL_TEXT") return "MEMORIAL_TEXT";
      if (context.requestedMode === "MEMORIAL_VOICE") return "MEMORIAL_VOICE";
      if (context.requestedMode === "MEMORIAL_VIDEO") return "MEMORIAL_VIDEO";
      return null;
    default:
      return null;
  }
}

function isLive(grant: LiveGrant, now: string): boolean {
  if (grant.revokedAt) return false;
  const nowMs = Date.parse(now);
  const fromMs = Date.parse(grant.validFrom);
  if (Number.isNaN(nowMs) || Number.isNaN(fromMs) || fromMs > nowMs) return false;
  if (grant.expiresAt) {
    const expiry = Date.parse(grant.expiresAt);
    if (Number.isNaN(expiry) || expiry <= nowMs) return false;
  }
  return true;
}

function audienceOk(grant: LiveGrant, audienceIds: readonly string[], resourceAudience: string | null | undefined): boolean {
  if (resourceAudience == null) {
    // Subject-level actions (e.g. memorial_voice, create_session) have no per-unit audience.
    // A whole-subject grant (audienceId == null) covers the subject; an audience-scoped grant
    // requires active membership in that audience.
    return grant.audienceId == null || audienceIds.includes(grant.audienceId);
  }
  if (!audienceIds.includes(resourceAudience)) return false;
  if (grant.audienceId && grant.audienceId !== resourceAudience) return false;
  if (grant.audienceId && !audienceIds.includes(grant.audienceId)) return false;
  return true;
}

function needsGrant(actor: Actor, action: AbacAction, resource: Resource): boolean {
  if (action === "export" && actor.roles.includes("EXECUTOR") && !actor.roles.includes("SUBJECT")) return true;
  if (!actor.roles.includes("VIEWER")) return false;
  if (actor.roles.includes("SUBJECT") && resource.ownerAccountId === actor.accountId) return false;
  return true;
}

function stateAllows(action: AbacAction, context: AbacContext): Decision | null {
  const state = context.subjectState;
  const bad = (reason = "invalid_subject_state") => decision(false, reason);
  const posthumousDraft = context.deceasedWithoutPriorAuthorization === true && state === "DRAFT";
  if (action === "open_posthumous") return posthumousDraft ? null : bad();
  if (
    posthumousDraft &&
    (action === "provision_replica" ||
      action === "contribute" ||
      action === "review_evidence" ||
      action === "approve_persona" ||
      action === "archive_view" ||
      action === "original_media")
  ) {
    return null;
  }
  if (action === "restore") return state === "FROZEN" ? null : bad();
  if (action === "request_activation") return state === "SEALED_LIVING" ? null : bad();
  if (action === "activate_memorial") return state === "ACTIVATION_PENDING" ? null : bad();
  if (action === "capture" || action === "preview" || action === "nominate_executor" || action === "style_finetune") {
    return LIVING.has(state) ? null : bad();
  }
  if (action === "memorial_text" || action === "memorial_voice" || action === "memorial_video") {
    return state === "ACTIVE_MEMORIAL" ? null : bad();
  }
  if (action === "archive_view" || action === "original_media" || action === "contribute" || action === "review" || action === "review_evidence" || action === "approve_persona") {
    return ARCHIVE_STATES.has(state) ? null : bad();
  }
  if (action === "create_session") {
    if (!context.requestedMode) return decision(false, "mode_required");
    if (context.requestedMode === "PREVIEW") return LIVING.has(state) ? null : bad();
    if (context.requestedMode === "ARCHIVE") return ARCHIVE_STATES.has(state) ? null : bad();
    return state === "ACTIVE_MEMORIAL" ? null : bad();
  }
  if (action === "provision_replica") {
    if (LIVING.has(state)) return null;
    if (context.deceasedWithoutPriorAuthorization === true && (state === "ACTIVE_MEMORIAL" || state === "ACTIVATION_PENDING")) {
      return null;
    }
    return bad();
  }
  if (action === "pause") {
    return state === "ACTIVE_MEMORIAL" || state === "FROZEN" || state === "ACTIVATION_PENDING" ? null : bad();
  }
  if (action === "provider_transfer") {
    return LIVING.has(state) || state === "ACTIVATION_PENDING" || state === "ACTIVE_MEMORIAL" ? null : bad();
  }
  return null;
}

function allowObligations(action: AbacAction): readonly string[] {
  if (action === "freeze") return ["bump_policy_epoch", "revoke_sessions", "audit", "outbox:subject.frozen"];
  if (action === "restore") return ["bump_policy_epoch", "audit", "clear_frozen_from_state"];
  if (action === "erase" || action === "revoke_consent") return ["bump_policy_epoch", "revoke_sessions", "audit"];
  if (action === "open_posthumous") return ["bump_policy_epoch", "audit", "outbox:subject.activated"];
  if (action === "memorial_voice" || action === "memorial_video") {
    return ["audit", "recheck_before_delivery", "disclose_ai", "persistent_disclosure"];
  }
  if (GENERATION.has(action)) return ["audit", "recheck_before_delivery", "disclose_ai"];
  return ["audit"];
}

function activationFacts(actor: Actor, context: AbacContext): Decision | null {
  const requester = context.requesterId;
  if (requester && context.approverIds?.includes(requester)) return decision(false, "self_approval");
  const required = context.requiredApprovals ?? 2;
  const count = context.approvalCount ?? new Set(context.approverIds ?? []).size;
  if (count < required) return decision(false, "insufficient_approvals");
  if (context.deathVerified !== true) return decision(false, "death_not_verified");
  if (context.publishedSnapshot !== true) return decision(false, "snapshot_not_published");
  if (actor.accountId === requester) return decision(false, "self_approval");
  return null;
}

/**
 * Default deny. Consent is per purpose. A subject wish beats a grant.
 * Frozen and deletion-pending subjects keep only governance actions.
 * Synthetic voice and avatar stay on feature_blocked while the flags are off.
 */
export function decide(
  actor: Actor,
  action: AbacAction,
  resource: Resource,
  context: AbacContext,
  matrix: PolicyMatrix = defaultPolicyMatrix,
): Decision {
  if (flagBlocked(action, context, resource)) return decision(false, "feature_blocked");

  if (actor.kind === "human" && !actor.adultAttested) return decision(false, "adult_attestation_required");

  if (actor.kind === "human" && actor.roles.length === 0) {
    if (actor.relationshipLabelOnly) return decision(false, "relationship_not_authority");
    return decision(false, "default_deny");
  }

  const active = new Set<PolicyCondition>();
  if (context.policyCondition) active.add(context.policyCondition);
  if (context.classifierUnavailable) active.add("classifier_unavailable");
  if (context.policyStoreFailed) active.add("policy_store_failure");
  let policyObligations: readonly string[] = [];
  for (const rule of matrix.rules) {
    if (!rule.conditions.some((condition) => active.has(condition))) continue;
    if (rule.reason === "freeze_required" && FREEZE_EXEMPT.has(action)) {
      policyObligations = rule.obligations;
      continue;
    }
    if (!inScope(rule.scope, action, context)) continue;
    return decision(false, rule.reason, rule.obligations);
  }

  if (context.subjectState === "DELETED" && action !== "read_deletion_status") {
    return decision(false, "subject_deleted");
  }
  if (context.subjectState === "FROZEN" && !FROZEN_ALLOWED.has(action)) return decision(false, "subject_frozen");
  if (context.subjectState === "DELETION_PENDING" && !DELETION_ALLOWED.has(action)) {
    return decision(false, "subject_deletion_pending");
  }

  const requester = context.requesterId ?? resource.requesterId;
  if ((action === "activate_memorial" || action === "review_activation") && requester && requester === actor.accountId) {
    return decision(false, "self_approval");
  }

  if (actor.kind === "service") {
    if (action !== "provider_transfer") return decision(false, "service_not_interactive");
    if (!actor.purposes?.includes("provider_transfer")) return decision(false, "purpose_not_granted");
  } else {
    if (action === "manage_consent" && actor.roles.includes("EXECUTOR") && !actor.roles.includes("SUBJECT")) {
      return decision(false, "cannot_expand_consent");
    }
    const permitting = actor.roles.filter(
      (role) =>
        ROLE_ACTIONS[role].includes(action) &&
        !(role === "OWNER" && OWNER_STEWARD.has(action) && context.deceasedWithoutPriorAuthorization !== true) &&
        // A living subject decides how their own persona speaks; an executor acts only once the memorial has moved on.
        !(role === "EXECUTOR" && action === "approve_persona" && LIVING.has(context.subjectState)),
    );
    if (permitting.length === 0) {
      if (actor.roles.includes("TRUST_OPERATOR") && CONTENT.has(action)) {
        return decision(false, "no_blanket_content_access");
      }
      return decision(false, "role_insufficient");
    }
    if (permitting.every((role) => role === "TRUST_OPERATOR") && !actor.mfa) {
      return decision(false, "mfa_required");
    }
    if (
      (action === "review" || action === "review_evidence" || action === "review_activation") &&
      actor.roles.includes("REVIEWER") &&
      !actor.roles.includes("TRUST_OPERATOR") &&
      !actor.roles.includes("SUBJECT") &&
      !permitting.includes("OWNER") &&
      context.assigned !== true
    ) {
      return decision(false, "not_assigned");
    }
    if (
      action === "contribute" &&
      actor.roles.includes("CONTRIBUTOR") &&
      !actor.roles.includes("SUBJECT") &&
      !permitting.includes("OWNER") &&
      context.assigned !== true
    ) {
      return decision(false, "not_assigned");
    }
    if (actor.roles.includes("SUBJECT") && resource.ownerAccountId && resource.ownerAccountId !== actor.accountId && permitting.every((role) => role === "SUBJECT")) {
      return decision(false, "role_insufficient");
    }
  }

  const consent = consentDecision(action, context, resource);
  if (consent) return consent;

  if (action === "erase" && actor.kind === "human" && actor.roles.includes("EXECUTOR") && !actor.roles.includes("SUBJECT") && context.deletionAuthorized !== true) {
    return decision(false, "deletion_not_granted");
  }

  const grantAction = grantActionFor(action, context);
  if (grantAction && needsGrant(actor, action, resource)) {
    const live = context.grants.filter(
      (grant) => grant.action === grantAction && grant.granteeAccountId === actor.accountId && isLive(grant, context.now),
    );
    if (live.length === 0) return decision(false, "grant_required");
    // A whole-subject export has no audience. Only an EXPORT grant without an audience authorises it; a grant scoped
    // to an audience covers a slice of the subject, not the archive, so it is refused.
    const covered =
      action === "export"
        ? live.some((grant) => !grant.audienceId)
        : live.some((grant) => audienceOk(grant, context.audienceIds, resource.audienceId));
    if (!covered) return decision(false, "audience_required");
  }

  if (action === "create_session" && actor.roles.includes("VIEWER") && !actor.roles.includes("SUBJECT") && context.requestedMode === "PREVIEW") {
    return decision(false, "role_insufficient");
  }

  const state = stateAllows(action, context);
  if (state) return state;

  if (action === "activate_memorial") {
    const facts = activationFacts(actor, context);
    if (facts) return facts;
  }

  const obligations = [...policyObligations, ...allowObligations(action)];
  return decision(true, "allow", obligations);
}
