export const MACHINE_IDS = ["subject", "asset", "replica", "erasure", "session", "streaming"] as const;
export type MachineId = (typeof MACHINE_IDS)[number];

export const DENY_REASONS = [
  "illegal_transition",
  "terminal_state",
  "unknown_machine",
  "unknown_state",
  "missing_frozen_from_state",
  "ineligible_restore_target",
  "resolution_not_reviewed",
  "insufficient_approvals",
  "self_approval",
  "death_not_verified",
  "snapshot_not_published",
  "erasure_not_verified",
  "explicit_retry_required",
  "stale_policy_epoch",
  "death_not_attested",
] as const;
export type DenyReasonCode = (typeof DENY_REASONS)[number];

export type DenyReason = { reason: DenyReasonCode };
export type TransitionOk = { to: string; effects: readonly string[] };
export type TransitionResult = TransitionOk | DenyReason;

export type TransitionContext = {
  frozenFromState?: string | null;
  resolutionReviewed?: boolean;
  approvalCount?: number;
  requiredApprovals?: number;
  selfApproval?: boolean;
  deathVerified?: boolean;
  publishedSnapshot?: boolean;
  erasureVerified?: boolean;
  legalHoldDocumented?: boolean;
  explicitRetry?: boolean;
  policyEpoch?: number;
  sessionPolicyEpoch?: number;
  /** The owner attested the subject died without enrolling (ADR 0008). */
  deathAttested?: boolean;
};

type Guard = (ctx: TransitionContext) => DenyReason | null;
type Edge = {
  to: string | ((ctx: TransitionContext) => string);
  effects: readonly string[];
  guard?: Guard;
};
type Table = Record<string, Partial<Record<string, Edge>>>;

const RESTORE_ELIGIBLE = new Set([
  "DRAFT",
  "ENROLLED",
  "CAPTURING",
  "REVIEW_READY",
  "SEALED_LIVING",
  "ACTIVATION_PENDING",
  "ACTIVE_MEMORIAL",
]);

function deny(reason: DenyReasonCode): DenyReason {
  return { reason };
}

function restoreGuard(ctx: TransitionContext): DenyReason | null {
  if (ctx.resolutionReviewed !== true) return deny("resolution_not_reviewed");
  if (!ctx.frozenFromState) return deny("missing_frozen_from_state");
  if (!RESTORE_ELIGIBLE.has(ctx.frozenFromState)) return deny("ineligible_restore_target");
  return null;
}

function activateGuard(ctx: TransitionContext): DenyReason | null {
  if (ctx.selfApproval === true) return deny("self_approval");
  const required = ctx.requiredApprovals ?? 2;
  if ((ctx.approvalCount ?? 0) < required) return deny("insufficient_approvals");
  if (ctx.deathVerified !== true) return deny("death_not_verified");
  if (ctx.publishedSnapshot !== true) return deny("snapshot_not_published");
  return null;
}

function posthumousGuard(ctx: TransitionContext): DenyReason | null {
  return ctx.deathAttested === true ? null : deny("death_not_attested");
}

function erasureGuard(ctx: TransitionContext): DenyReason | null {
  if (ctx.erasureVerified === true || ctx.legalHoldDocumented === true) return null;
  return deny("erasure_not_verified");
}

function retryGuard(ctx: TransitionContext): DenyReason | null {
  if (ctx.explicitRetry === true) return null;
  return deny("explicit_retry_required");
}

function epochGuard(ctx: TransitionContext): DenyReason | null {
  if (ctx.policyEpoch == null || ctx.sessionPolicyEpoch == null) return deny("stale_policy_epoch");
  if (ctx.policyEpoch !== ctx.sessionPolicyEpoch) return deny("stale_policy_epoch");
  return null;
}

function blank(states: readonly string[]): Table {
  const table: Table = {};
  for (const state of states) table[state] = {};
  return table;
}

function add(table: Table, from: readonly string[], event: string, edge: Edge): void {
  for (const state of from) {
    const row = table[state];
    if (!row) continue;
    row[event] = edge;
  }
}

const SUBJECT_STATES = [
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

const SUBJECT_EVENTS = [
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

const FREEZABLE = [
  "DRAFT",
  "ENROLLED",
  "CAPTURING",
  "REVIEW_READY",
  "SEALED_LIVING",
  "ACTIVATION_PENDING",
  "ACTIVE_MEMORIAL",
] as const;

const DELETABLE_SUBJECT = [...FREEZABLE, "FROZEN"] as const;

const ASSET_STATES = [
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

const ASSET_EVENTS = [
  "upload_stored",
  "scan_passed",
  "type_checked",
  "fail",
  "start_processing",
  "processing_complete",
  "approve",
  "reject",
  "supersede",
  "restrict",
  "request_deletion",
  "confirm_deleted",
] as const;

const REPLICA_STATES = [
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

const REPLICA_EVENTS = [
  "request",
  "begin_provisioning",
  "provisioned",
  "fail",
  "approve",
  "activate",
  "suspend",
  "retry",
  "begin_deletion",
  "purged",
] as const;

const ERASURE_STATES = ["REQUESTED", "ACCESS_DENIED", "PURGING", "PURGE_PENDING", "COMPLETED", "FAILED"] as const;
const ERASURE_EVENTS = ["deny_access", "start", "hold", "complete", "fail", "retry"] as const;

const SESSION_STATES = ["ACTIVE", "SUSPENDED", "CLOSED", "EXPIRED"] as const;
const SESSION_EVENTS = ["suspend", "resume", "close", "expire"] as const;

const STREAM_STATES = [
  "IDLE",
  "LISTENING",
  "FINALIZING_ASR",
  "THINKING",
  "VERIFIED_OUTPUT",
  "SPEAKING",
  "RENDERING",
  "INTERRUPTING",
  "SUSPENDED",
  "ERROR",
  "CLOSED",
] as const;

const STREAM_EVENTS = [
  "start_listening",
  "end_of_speech",
  "asr_final",
  "verified",
  "begin_speaking",
  "begin_rendering",
  "complete_text",
  "media_ended",
  "interrupt",
  "interrupt_settled",
  "suspend",
  "fail",
  "close",
] as const;

const INTERRUPTIBLE = [
  "IDLE",
  "LISTENING",
  "FINALIZING_ASR",
  "THINKING",
  "VERIFIED_OUTPUT",
  "SPEAKING",
  "RENDERING",
] as const;

function buildSubject(): Table {
  const table = blank(SUBJECT_STATES);
  add(table, ["DRAFT"], "enroll", { to: "ENROLLED", effects: ["audit"] });
  add(table, ["ENROLLED"], "start_capture", { to: "CAPTURING", effects: ["audit"] });
  add(table, ["CAPTURING"], "mark_review_ready", { to: "REVIEW_READY", effects: ["audit"] });
  add(table, ["REVIEW_READY"], "seal", { to: "SEALED_LIVING", effects: ["audit", "outbox:subject.sealed"] });
  add(table, ["REVIEW_READY", "SEALED_LIVING"], "revise", { to: "CAPTURING", effects: ["audit", "outbox:subject.revised"] });
  add(table, ["SEALED_LIVING"], "request_activation", {
    to: "ACTIVATION_PENDING",
    effects: ["audit", "outbox:subject.activation_requested"],
  });
  add(table, ["ACTIVATION_PENDING"], "reject_activation", {
    to: "SEALED_LIVING",
    effects: ["audit", "outbox:subject.activation_rejected"],
  });
  add(table, ["ACTIVATION_PENDING"], "activate", {
    to: "ACTIVE_MEMORIAL",
    effects: ["bump_policy_epoch", "audit", "outbox:subject.activated"],
    guard: activateGuard,
  });
  add(table, ["DRAFT"], "open_posthumous", {
    to: "ACTIVE_MEMORIAL",
    effects: ["bump_policy_epoch", "audit", "outbox:subject.activated"],
    guard: posthumousGuard,
  });
  add(table, FREEZABLE, "freeze", {
    to: "FROZEN",
    effects: ["bump_policy_epoch", "audit", "outbox:subject.frozen", "revoke_sessions", "set_frozen_from_state"],
  });
  add(table, ["FROZEN"], "restore", {
    to: (ctx) => ctx.frozenFromState ?? "FROZEN",
    effects: ["bump_policy_epoch", "audit", "outbox:subject.restored", "clear_frozen_from_state"],
    guard: restoreGuard,
  });
  add(table, DELETABLE_SUBJECT, "request_deletion", {
    to: "DELETION_PENDING",
    effects: ["bump_policy_epoch", "audit", "outbox:subject.deletion_pending", "revoke_sessions"],
  });
  add(table, ["DELETION_PENDING"], "confirm_deleted", {
    to: "DELETED",
    effects: ["bump_policy_epoch", "audit", "outbox:subject.deleted"],
    guard: erasureGuard,
  });
  return table;
}

function buildAsset(): Table {
  const table = blank(ASSET_STATES);
  add(table, ["UPLOADING"], "upload_stored", { to: "QUARANTINED", effects: ["audit", "outbox:asset.quarantined"] });
  add(table, ["QUARANTINED"], "scan_passed", { to: "SCANNED", effects: ["audit"] });
  // An uploaded file whose first bytes match its declared type goes to a person for review (ADR 0250).
  add(table, ["QUARANTINED"], "type_checked", { to: "REVIEW_REQUIRED", effects: ["audit"] });
  add(table, ["UPLOADING", "QUARANTINED", "PROCESSING"], "fail", { to: "FAILED", effects: ["audit", "outbox:asset.failed"] });
  add(table, ["SCANNED"], "start_processing", { to: "PROCESSING", effects: ["audit"] });
  add(table, ["PROCESSING"], "processing_complete", { to: "REVIEW_REQUIRED", effects: ["audit"] });
  add(table, ["REVIEW_REQUIRED"], "approve", { to: "APPROVED", effects: ["audit", "outbox:asset.approved"] });
  add(table, ["REVIEW_REQUIRED"], "reject", { to: "REJECTED", effects: ["audit", "outbox:asset.rejected"] });
  add(table, ["APPROVED"], "supersede", { to: "SUPERSEDED", effects: ["audit"] });
  add(table, ["APPROVED"], "restrict", {
    to: "RESTRICTED",
    effects: ["bump_policy_epoch", "audit", "outbox:asset.restricted", "revoke_sessions"],
  });
  add(table, ["APPROVED", "REJECTED", "SUPERSEDED", "RESTRICTED", "FAILED"], "request_deletion", {
    to: "DELETION_PENDING",
    effects: ["bump_policy_epoch", "audit", "outbox:asset.deletion_pending"],
  });
  add(table, ["DELETION_PENDING"], "confirm_deleted", {
    to: "DELETED",
    effects: ["bump_policy_epoch", "audit", "outbox:asset.deleted"],
    guard: erasureGuard,
  });
  return table;
}

function buildReplica(): Table {
  const table = blank(REPLICA_STATES);
  add(table, ["DISABLED"], "request", { to: "ELIGIBILITY_PENDING", effects: ["audit"] });
  add(table, ["ELIGIBILITY_PENDING"], "begin_provisioning", {
    to: "PROVISIONING",
    effects: ["audit", "outbox:replica.provisioning"],
  });
  add(table, ["PROVISIONING"], "provisioned", { to: "VALIDATING", effects: ["audit"] });
  add(table, ["PROVISIONING", "VALIDATING"], "fail", { to: "FAILED", effects: ["audit", "outbox:replica.failed"] });
  add(table, ["VALIDATING"], "approve", { to: "APPROVED", effects: ["audit"] });
  add(table, ["APPROVED"], "activate", {
    to: "ACTIVE",
    effects: ["bump_policy_epoch", "audit", "outbox:replica.activated"],
  });
  add(table, ["ACTIVE"], "suspend", {
    to: "SUSPENDED",
    effects: ["bump_policy_epoch", "audit", "outbox:replica.suspended", "revoke_sessions"],
  });
  add(table, ["FAILED"], "retry", {
    to: "ELIGIBILITY_PENDING",
    effects: ["audit", "outbox:replica.retry"],
    guard: retryGuard,
  });
  add(table, ["SUSPENDED", "FAILED", "DISABLED", "ELIGIBILITY_PENDING", "APPROVED"], "begin_deletion", {
    to: "DELETING",
    effects: ["bump_policy_epoch", "audit", "outbox:replica.deleting", "revoke_sessions"],
  });
  add(table, ["DELETING"], "purged", {
    to: "DELETED",
    effects: ["audit", "outbox:replica.deleted"],
    guard: erasureGuard,
  });
  return table;
}

function buildErasure(): Table {
  const table = blank(ERASURE_STATES);
  add(table, ["REQUESTED"], "deny_access", { to: "ACCESS_DENIED", effects: ["audit", "outbox:erasure.access_denied"] });
  add(table, ["REQUESTED"], "start", {
    to: "PURGING",
    effects: ["bump_policy_epoch", "audit", "outbox:erasure.purging", "revoke_sessions"],
  });
  add(table, ["PURGING"], "hold", { to: "PURGE_PENDING", effects: ["audit", "outbox:erasure.purge_pending"] });
  add(table, ["PURGING", "PURGE_PENDING"], "complete", {
    to: "COMPLETED",
    effects: ["audit", "outbox:erasure.completed"],
    guard: erasureGuard,
  });
  add(table, ["PURGING", "PURGE_PENDING"], "fail", { to: "FAILED", effects: ["audit", "outbox:erasure.failed"] });
  add(table, ["FAILED"], "retry", { to: "PURGING", effects: ["audit", "outbox:erasure.purging"] });
  return table;
}

function buildSession(): Table {
  const table = blank(SESSION_STATES);
  add(table, ["ACTIVE"], "suspend", {
    to: "SUSPENDED",
    effects: ["cancel_media", "audit", "outbox:session.suspended"],
  });
  add(table, ["SUSPENDED"], "resume", {
    to: "ACTIVE",
    effects: ["audit", "outbox:session.resumed"],
    guard: epochGuard,
  });
  add(table, ["ACTIVE", "SUSPENDED"], "close", { to: "CLOSED", effects: ["audit", "outbox:session.closed"] });
  add(table, ["ACTIVE", "SUSPENDED"], "expire", { to: "EXPIRED", effects: ["audit", "outbox:session.expired"] });
  return table;
}

function buildStreaming(): Table {
  const table = blank(STREAM_STATES);
  const live = STREAM_STATES.filter((state) => state !== "CLOSED");
  const fallible = STREAM_STATES.filter((state) => state !== "ERROR" && state !== "CLOSED");
  const suspendable = STREAM_STATES.filter((state) => state !== "SUSPENDED" && state !== "ERROR" && state !== "CLOSED");
  add(table, ["IDLE"], "start_listening", { to: "LISTENING", effects: ["audit"] });
  add(table, ["LISTENING"], "end_of_speech", { to: "FINALIZING_ASR", effects: ["audit"] });
  add(table, ["FINALIZING_ASR"], "asr_final", { to: "THINKING", effects: ["audit"] });
  add(table, ["THINKING"], "verified", { to: "VERIFIED_OUTPUT", effects: ["audit"] });
  add(table, ["VERIFIED_OUTPUT"], "begin_speaking", { to: "SPEAKING", effects: ["audit"] });
  add(table, ["VERIFIED_OUTPUT"], "begin_rendering", { to: "RENDERING", effects: ["audit"] });
  add(table, ["VERIFIED_OUTPUT"], "complete_text", { to: "IDLE", effects: ["audit"] });
  add(table, ["SPEAKING", "RENDERING"], "media_ended", { to: "IDLE", effects: ["audit"] });
  add(table, INTERRUPTIBLE, "interrupt", {
    to: "INTERRUPTING",
    effects: ["bump_generation", "cancel_media", "outbox:turn.cancelled"],
  });
  add(table, ["INTERRUPTING"], "interrupt_settled", { to: "IDLE", effects: ["cancel_media"] });
  add(table, suspendable, "suspend", {
    to: "SUSPENDED",
    effects: ["cancel_media", "outbox:session.suspended"],
  });
  add(table, fallible, "fail", { to: "ERROR", effects: ["cancel_media", "audit", "outbox:session.error"] });
  add(table, live, "close", { to: "CLOSED", effects: ["audit", "outbox:session.closed", "cancel_media"] });
  return table;
}

const MACHINES: Record<MachineId, { table: Table; terminal: ReadonlySet<string>; states: readonly string[]; events: readonly string[] }> = {
  subject: { table: buildSubject(), terminal: new Set(["DELETED"]), states: SUBJECT_STATES, events: SUBJECT_EVENTS },
  asset: { table: buildAsset(), terminal: new Set(["DELETED"]), states: ASSET_STATES, events: ASSET_EVENTS },
  replica: { table: buildReplica(), terminal: new Set(["DELETED"]), states: REPLICA_STATES, events: REPLICA_EVENTS },
  erasure: {
    table: buildErasure(),
    terminal: new Set(["ACCESS_DENIED", "COMPLETED"]),
    states: ERASURE_STATES,
    events: ERASURE_EVENTS,
  },
  session: { table: buildSession(), terminal: new Set(["CLOSED", "EXPIRED"]), states: SESSION_STATES, events: SESSION_EVENTS },
  streaming: { table: buildStreaming(), terminal: new Set(["CLOSED"]), states: STREAM_STATES, events: STREAM_EVENTS },
};

export const MACHINE_CATALOG = {
  subject: { states: SUBJECT_STATES, events: SUBJECT_EVENTS, terminal: ["DELETED"] },
  asset: { states: ASSET_STATES, events: ASSET_EVENTS, terminal: ["DELETED"] },
  replica: { states: REPLICA_STATES, events: REPLICA_EVENTS, terminal: ["DELETED"] },
  erasure: { states: ERASURE_STATES, events: ERASURE_EVENTS, terminal: ["ACCESS_DENIED", "COMPLETED"] },
  session: { states: SESSION_STATES, events: SESSION_EVENTS, terminal: ["CLOSED", "EXPIRED"] },
  streaming: { states: STREAM_STATES, events: STREAM_EVENTS, terminal: ["CLOSED"] },
} as const;

export function isTransitionOk(result: TransitionResult): result is TransitionOk {
  return "to" in result;
}

export function transition(machine: string, from: string, event: string, ctx: TransitionContext = {}): TransitionResult {
  const spec = MACHINES[machine as MachineId];
  if (!spec) return deny("unknown_machine");
  const row = spec.table[from];
  if (!row) return deny("unknown_state");
  const edge = row[event];
  if (!edge) return deny(spec.terminal.has(from) ? "terminal_state" : "illegal_transition");
  const blocked = edge.guard?.(ctx);
  if (blocked) return blocked;
  const to = typeof edge.to === "function" ? edge.to(ctx) : edge.to;
  return { to, effects: edge.effects };
}
