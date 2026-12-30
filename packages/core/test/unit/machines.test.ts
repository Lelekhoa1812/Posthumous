import { describe, expect, it } from "vitest";
import { MACHINE_CATALOG, MACHINE_IDS, transition, type TransitionContext, type TransitionOk } from "../../src/index";

const PERMISSIVE: TransitionContext = {
  frozenFromState: "ACTIVE_MEMORIAL",
  resolutionReviewed: true,
  approvalCount: 2,
  requiredApprovals: 2,
  selfApproval: false,
  deathVerified: true,
  publishedSnapshot: true,
  erasureVerified: true,
  legalHoldDocumented: false,
  explicitRetry: true,
  policyEpoch: 4,
  sessionPolicyEpoch: 4,
  deathAttested: true,
};

type Legal = Map<string, TransitionOk>;

function put(legal: Legal, machine: string, from: readonly string[], event: string, to: string, effects: readonly string[]): void {
  for (const state of from) legal.set(`${machine}|${state}|${event}`, { to, effects });
}

function legalEdges(): Legal {
  const legal: Legal = new Map();
  put(legal, "subject", ["DRAFT"], "enroll", "ENROLLED", ["audit"]);
  put(legal, "subject", ["ENROLLED"], "start_capture", "CAPTURING", ["audit"]);
  put(legal, "subject", ["CAPTURING"], "mark_review_ready", "REVIEW_READY", ["audit"]);
  put(legal, "subject", ["REVIEW_READY"], "seal", "SEALED_LIVING", ["audit", "outbox:subject.sealed"]);
  put(legal, "subject", ["REVIEW_READY", "SEALED_LIVING"], "revise", "CAPTURING", ["audit", "outbox:subject.revised"]);
  put(legal, "subject", ["SEALED_LIVING"], "request_activation", "ACTIVATION_PENDING", ["audit", "outbox:subject.activation_requested"]);
  put(legal, "subject", ["ACTIVATION_PENDING"], "reject_activation", "SEALED_LIVING", ["audit", "outbox:subject.activation_rejected"]);
  put(legal, "subject", ["ACTIVATION_PENDING"], "activate", "ACTIVE_MEMORIAL", ["bump_policy_epoch", "audit", "outbox:subject.activated"]);
  put(legal, "subject", ["DRAFT"], "open_posthumous", "ACTIVE_MEMORIAL", ["bump_policy_epoch", "audit", "outbox:subject.activated"]);
  put(legal, "subject", ["DRAFT", "ENROLLED", "CAPTURING", "REVIEW_READY", "SEALED_LIVING", "ACTIVATION_PENDING", "ACTIVE_MEMORIAL"], "freeze", "FROZEN", ["bump_policy_epoch", "audit", "outbox:subject.frozen", "revoke_sessions", "set_frozen_from_state"]);
  put(legal, "subject", ["FROZEN"], "restore", "ACTIVE_MEMORIAL", ["bump_policy_epoch", "audit", "outbox:subject.restored", "clear_frozen_from_state"]);
  put(legal, "subject", ["DRAFT", "ENROLLED", "CAPTURING", "REVIEW_READY", "SEALED_LIVING", "ACTIVATION_PENDING", "ACTIVE_MEMORIAL", "FROZEN"], "request_deletion", "DELETION_PENDING", ["bump_policy_epoch", "audit", "outbox:subject.deletion_pending", "revoke_sessions"]);
  put(legal, "subject", ["DELETION_PENDING"], "confirm_deleted", "DELETED", ["bump_policy_epoch", "audit", "outbox:subject.deleted"]);

  put(legal, "asset", ["UPLOADING"], "upload_stored", "QUARANTINED", ["audit", "outbox:asset.quarantined"]);
  put(legal, "asset", ["QUARANTINED"], "scan_passed", "SCANNED", ["audit"]);
  put(legal, "asset", ["QUARANTINED"], "type_checked", "REVIEW_REQUIRED", ["audit"]);
  put(legal, "asset", ["UPLOADING", "QUARANTINED", "PROCESSING"], "fail", "FAILED", ["audit", "outbox:asset.failed"]);
  put(legal, "asset", ["SCANNED"], "start_processing", "PROCESSING", ["audit"]);
  put(legal, "asset", ["PROCESSING"], "processing_complete", "REVIEW_REQUIRED", ["audit"]);
  put(legal, "asset", ["REVIEW_REQUIRED"], "approve", "APPROVED", ["audit", "outbox:asset.approved"]);
  put(legal, "asset", ["REVIEW_REQUIRED"], "reject", "REJECTED", ["audit", "outbox:asset.rejected"]);
  put(legal, "asset", ["APPROVED"], "supersede", "SUPERSEDED", ["audit"]);
  put(legal, "asset", ["APPROVED"], "restrict", "RESTRICTED", ["bump_policy_epoch", "audit", "outbox:asset.restricted", "revoke_sessions"]);
  put(legal, "asset", ["APPROVED", "REJECTED", "SUPERSEDED", "RESTRICTED", "FAILED"], "request_deletion", "DELETION_PENDING", ["bump_policy_epoch", "audit", "outbox:asset.deletion_pending"]);
  put(legal, "asset", ["DELETION_PENDING"], "confirm_deleted", "DELETED", ["bump_policy_epoch", "audit", "outbox:asset.deleted"]);

  put(legal, "replica", ["DISABLED"], "request", "ELIGIBILITY_PENDING", ["audit"]);
  put(legal, "replica", ["ELIGIBILITY_PENDING"], "begin_provisioning", "PROVISIONING", ["audit", "outbox:replica.provisioning"]);
  put(legal, "replica", ["PROVISIONING"], "provisioned", "VALIDATING", ["audit"]);
  put(legal, "replica", ["PROVISIONING", "VALIDATING"], "fail", "FAILED", ["audit", "outbox:replica.failed"]);
  put(legal, "replica", ["VALIDATING"], "approve", "APPROVED", ["audit"]);
  put(legal, "replica", ["APPROVED"], "activate", "ACTIVE", ["bump_policy_epoch", "audit", "outbox:replica.activated"]);
  put(legal, "replica", ["ACTIVE"], "suspend", "SUSPENDED", ["bump_policy_epoch", "audit", "outbox:replica.suspended", "revoke_sessions"]);
  put(legal, "replica", ["FAILED"], "retry", "ELIGIBILITY_PENDING", ["audit", "outbox:replica.retry"]);
  put(legal, "replica", ["SUSPENDED", "FAILED", "DISABLED", "ELIGIBILITY_PENDING", "APPROVED"], "begin_deletion", "DELETING", ["bump_policy_epoch", "audit", "outbox:replica.deleting", "revoke_sessions"]);
  put(legal, "replica", ["DELETING"], "purged", "DELETED", ["audit", "outbox:replica.deleted"]);

  put(legal, "erasure", ["REQUESTED"], "deny_access", "ACCESS_DENIED", ["audit", "outbox:erasure.access_denied"]);
  put(legal, "erasure", ["REQUESTED"], "start", "PURGING", ["bump_policy_epoch", "audit", "outbox:erasure.purging", "revoke_sessions"]);
  put(legal, "erasure", ["PURGING"], "hold", "PURGE_PENDING", ["audit", "outbox:erasure.purge_pending"]);
  put(legal, "erasure", ["PURGING", "PURGE_PENDING"], "complete", "COMPLETED", ["audit", "outbox:erasure.completed"]);
  put(legal, "erasure", ["PURGING", "PURGE_PENDING"], "fail", "FAILED", ["audit", "outbox:erasure.failed"]);
  put(legal, "erasure", ["FAILED"], "retry", "PURGING", ["audit", "outbox:erasure.purging"]);

  put(legal, "session", ["ACTIVE"], "suspend", "SUSPENDED", ["cancel_media", "audit", "outbox:session.suspended"]);
  put(legal, "session", ["SUSPENDED"], "resume", "ACTIVE", ["audit", "outbox:session.resumed"]);
  put(legal, "session", ["ACTIVE", "SUSPENDED"], "close", "CLOSED", ["audit", "outbox:session.closed"]);
  put(legal, "session", ["ACTIVE", "SUSPENDED"], "expire", "EXPIRED", ["audit", "outbox:session.expired"]);

  const stream = MACHINE_CATALOG.streaming.states;
  put(legal, "streaming", ["IDLE"], "start_listening", "LISTENING", ["audit"]);
  put(legal, "streaming", ["LISTENING"], "end_of_speech", "FINALIZING_ASR", ["audit"]);
  put(legal, "streaming", ["FINALIZING_ASR"], "asr_final", "THINKING", ["audit"]);
  put(legal, "streaming", ["THINKING"], "verified", "VERIFIED_OUTPUT", ["audit"]);
  put(legal, "streaming", ["VERIFIED_OUTPUT"], "begin_speaking", "SPEAKING", ["audit"]);
  put(legal, "streaming", ["VERIFIED_OUTPUT"], "begin_rendering", "RENDERING", ["audit"]);
  put(legal, "streaming", ["VERIFIED_OUTPUT"], "complete_text", "IDLE", ["audit"]);
  put(legal, "streaming", ["SPEAKING", "RENDERING"], "media_ended", "IDLE", ["audit"]);
  put(legal, "streaming", ["IDLE", "LISTENING", "FINALIZING_ASR", "THINKING", "VERIFIED_OUTPUT", "SPEAKING", "RENDERING"], "interrupt", "INTERRUPTING", ["bump_generation", "cancel_media", "outbox:turn.cancelled"]);
  put(legal, "streaming", ["INTERRUPTING"], "interrupt_settled", "IDLE", ["cancel_media"]);
  put(legal, "streaming", stream.filter((state) => state !== "SUSPENDED" && state !== "ERROR" && state !== "CLOSED"), "suspend", "SUSPENDED", ["cancel_media", "outbox:session.suspended"]);
  put(legal, "streaming", stream.filter((state) => state !== "ERROR" && state !== "CLOSED"), "fail", "ERROR", ["cancel_media", "audit", "outbox:session.error"]);
  put(legal, "streaming", stream.filter((state) => state !== "CLOSED"), "close", "CLOSED", ["audit", "outbox:session.closed", "cancel_media"]);
  return legal;
}

describe("lifecycle machines", () => {
  const legal = legalEdges();

  it("covers every state and event pair", () => {
    let pairs = 0;
    let allowed = 0;
    for (const machine of MACHINE_IDS) {
      const spec = MACHINE_CATALOG[machine];
      for (const state of spec.states) {
        for (const event of spec.events) {
          pairs += 1;
          const result = transition(machine, state, event, PERMISSIVE);
          const expected = legal.get(`${machine}|${state}|${event}`);
          if (expected) {
            allowed += 1;
            expect(result, `${machine} ${state} ${event}`).toEqual(expected);
          } else {
            const terminal = spec.terminal as readonly string[];
            const reason = terminal.includes(state) ? "terminal_state" : "illegal_transition";
            expect(result, `${machine} ${state} ${event}`).toEqual({ reason });
          }
        }
      }
    }
    expect(legal.size).toBe(118);
    expect(allowed).toBe(118);
    expect(pairs).toBe(569);
  });

  it("restores the recorded frozen_from_state", () => {
    expect(transition("subject", "FROZEN", "restore", { ...PERMISSIVE, frozenFromState: "CAPTURING" })).toEqual({
      to: "CAPTURING",
      effects: ["bump_policy_epoch", "audit", "outbox:subject.restored", "clear_frozen_from_state"],
    });
  });

  it("rejects restore without a reviewed resolution", () => {
    expect(transition("subject", "FROZEN", "restore", { ...PERMISSIVE, resolutionReviewed: false })).toMatchObject({ reason: "resolution_not_reviewed" });
  });

  it("rejects restore with no frozen_from_state", () => {
    expect(transition("subject", "FROZEN", "restore", { ...PERMISSIVE, frozenFromState: null })).toMatchObject({ reason: "missing_frozen_from_state" });
  });

  it("rejects restore to a deleted state", () => {
    expect(transition("subject", "FROZEN", "restore", { ...PERMISSIVE, frozenFromState: "DELETED" })).toMatchObject({ reason: "ineligible_restore_target" });
  });

  it("rejects activation by the requester", () => {
    expect(transition("subject", "ACTIVATION_PENDING", "activate", { ...PERMISSIVE, selfApproval: true })).toMatchObject({ reason: "self_approval" });
  });

  it("rejects activation below two approvals", () => {
    expect(transition("subject", "ACTIVATION_PENDING", "activate", { ...PERMISSIVE, approvalCount: 1 })).toMatchObject({ reason: "insufficient_approvals" });
  });

  it("rejects activation without verified death", () => {
    expect(transition("subject", "ACTIVATION_PENDING", "activate", { ...PERMISSIVE, deathVerified: false })).toMatchObject({ reason: "death_not_verified" });
  });

  it("rejects activation without a published snapshot", () => {
    expect(transition("subject", "ACTIVATION_PENDING", "activate", { ...PERMISSIVE, publishedSnapshot: false })).toMatchObject({ reason: "snapshot_not_published" });
  });

  it("allows deletion when a legal hold is documented", () => {
    expect(transition("subject", "DELETION_PENDING", "confirm_deleted", { erasureVerified: false, legalHoldDocumented: true })).toMatchObject({ to: "DELETED" });
    expect(transition("subject", "DRAFT", "open_posthumous", { ...PERMISSIVE, deathAttested: false })).toMatchObject({ reason: "death_not_attested" });
    expect(transition("subject", "ENROLLED", "open_posthumous", PERMISSIVE)).toMatchObject({ reason: "illegal_transition" });
  });

  it("rejects deletion without proof", () => {
    expect(transition("asset", "DELETION_PENDING", "confirm_deleted", {})).toMatchObject({ reason: "erasure_not_verified" });
  });

  it("rejects replica retry without an explicit request", () => {
    expect(transition("replica", "FAILED", "retry", { explicitRetry: false })).toMatchObject({ reason: "explicit_retry_required" });
  });

  it("rejects a session resume on a stale epoch", () => {
    expect(transition("session", "SUSPENDED", "resume", { policyEpoch: 5, sessionPolicyEpoch: 4 })).toMatchObject({ reason: "stale_policy_epoch" });
  });

  it("rejects a session resume when the epoch is missing", () => {
    expect(transition("session", "SUSPENDED", "resume", {})).toMatchObject({ reason: "stale_policy_epoch" });
  });

  it("rejects an unknown machine and an unknown state", () => {
    expect(transition("nope", "DRAFT", "enroll")).toMatchObject({ reason: "unknown_machine" });
    expect(transition("subject", "NOPE", "enroll")).toMatchObject({ reason: "unknown_state" });
  });
});
