import {
  AuthorityCaseDecisionRequestSchema,
  AuthorityCaseResponseSchema,
  CreateActivationCaseRequestSchema,
  OpenDisputeRequestSchema,
  type AuthorityCaseDecisionRequest,
  type AuthorityCaseResponse,
  type CreateActivationCaseRequest,
  type OpenDisputeRequest,
} from "@posthumous/contracts";
import { sql } from "@posthumous/db";
import { requireAbac } from "./abac-context";
import { runMutation } from "./execute";
import { assertStepUpFresh } from "./step-up";
import { ServiceError } from "./errors";
import type { ServiceActor, ServiceOpts } from "./types";

type ReviewerDecision = { reviewer_id: string; decision: string };

function toCaseResponse(
  row: {
    id: string;
    subject_id: string;
    type: string;
    status: string;
    required_approvals: number;
    reviewer_decisions: unknown;
  },
  requestId: string,
): AuthorityCaseResponse {
  const decisions = Array.isArray(row.reviewer_decisions) ? (row.reviewer_decisions as ReviewerDecision[]) : [];
  const approvalCount = new Set(decisions.filter((d) => d.decision === "APPROVE").map((d) => d.reviewer_id)).size;
  return AuthorityCaseResponseSchema.parse({
    id: row.id,
    subjectId: row.subject_id,
    type: row.type,
    status: row.status,
    requiredApprovals: row.required_approvals,
    approvalCount,
    requestId,
  });
}

export async function openCase(
  actor: ServiceActor,
  input: CreateActivationCaseRequest,
  opts?: ServiceOpts,
): Promise<AuthorityCaseResponse> {
  return runMutation(actor, input, CreateActivationCaseRequestSchema, opts, {
    route: "authority_cases.open",
    auditAction: "authority_case.open",
    targetType: "authority_case",
  }, {
    resolveWorkspaceId: async (tx, v) => {
      const subject = await tx.selectFrom("subjects").select("workspace_id").where("id", "=", v.subjectId).executeTakeFirst();
      return subject?.workspace_id ?? null;
    },
    precheck: async (tx) => {
      await requireAbac(tx, actor.accountId, input.subjectId, "open_dispute", {
        action: "authority_case.open",
        targetType: "authority_case",
        targetId: null,
        traceId: actor.traceId,
        ...(actor.sessionFingerprint !== undefined ? { sessionFingerprint: actor.sessionFingerprint } : {}),
      });
    },
    body: async (tx, requestId, _validated, audit) => {
      const subject = await tx.selectFrom("subjects").select(["workspace_id"]).where("id", "=", input.subjectId).executeTakeFirstOrThrow();
      audit.setWorkspaceId(subject.workspace_id);
      const inserted = await tx
        .insertInto("authority_cases")
        .values({
          workspace_id: subject.workspace_id,
          subject_id: input.subjectId,
          type: "ACTIVATION",
          requester_id: actor.accountId,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      return toCaseResponse(inserted, requestId);
    },
    idempotencyResponse: (r) => ({
      id: r.id,
      subjectId: r.subjectId,
      type: r.type,
      status: r.status,
      requestId: r.requestId,
    }),
    httpStatus: 201,
  });
}

export async function recordDecision(
  actor: ServiceActor,
  input: AuthorityCaseDecisionRequest,
  opts?: ServiceOpts,
): Promise<AuthorityCaseResponse> {
  return runMutation(actor, input, AuthorityCaseDecisionRequestSchema, opts, {
    route: "authority_cases.decision",
    auditAction: "authority_case.decision",
    targetType: "authority_case",
    targetId: input.caseId,
    privilegedStepUp: true,
  }, {
    requireStepUp: assertStepUpFresh,
    resolveWorkspaceId: async (tx, v) => {
      const row = await tx.selectFrom("authority_cases").select("workspace_id").where("id", "=", v.caseId).executeTakeFirst();
      return row?.workspace_id ?? null;
    },
    precheck: async (tx, audit) => {
      const row = await tx.selectFrom("authority_cases").selectAll().where("id", "=", input.caseId).executeTakeFirst();
      if (!row) throw new ServiceError("not_found", "case_not_found");
      audit.setWorkspaceId(row.workspace_id);
      await requireAbac(tx, actor.accountId, row.subject_id, "review_activation", {
        action: "authority_case.decision",
        targetType: "authority_case",
        targetId: input.caseId,
        traceId: actor.traceId,
        ...(actor.sessionFingerprint !== undefined ? { sessionFingerprint: actor.sessionFingerprint } : {}),
      }, {
        requesterId: row.requester_id,
        requiredApprovals: row.required_approvals,
        approvalCount: 0,
        approverIds: [],
      });
    },
    body: async (tx, requestId, _validated, audit) => {
      const current = await tx
        .selectFrom("authority_cases")
        .selectAll()
        .where("id", "=", input.caseId)
        .forUpdate()
        .executeTakeFirstOrThrow();
      audit.setWorkspaceId(current.workspace_id);
      const decisions = Array.isArray(current.reviewer_decisions) ? [...(current.reviewer_decisions as ReviewerDecision[])] : [];
      decisions.push({ reviewer_id: actor.accountId, decision: input.decision });
      const approves = decisions.filter((d) => d.decision === "APPROVE").length;
      let status = current.status;
      if (input.decision === "REJECT") status = "REJECTED";
      else if (input.decision === "APPROVE" && approves >= current.required_approvals) status = "APPROVED";
      const updated = await tx
        .updateTable("authority_cases")
        .set({
          reviewer_decisions: sql`${JSON.stringify(decisions)}::jsonb` as never,
          status,
        })
        .where("id", "=", input.caseId)
        .returningAll()
        .executeTakeFirstOrThrow();
      const bumped = await sql<{ epoch: number | string }>`
        select app.bump_policy_epoch(${updated.subject_id}::uuid, ${"authority_case.decision"}) as epoch
      `.execute(tx);
      const epoch = bumped.rows[0]?.epoch !== undefined ? Number(bumped.rows[0].epoch) : null;
      audit.setPolicyEpoch(epoch);
      return toCaseResponse(updated, requestId);
    },
    idempotencyResponse: (r) => ({ id: r.id, status: r.status, approvalCount: r.approvalCount, requestId: r.requestId }),
  });
}
/**
 * Opens a DISPUTE case. Only ABAC `open_dispute` roles may open one (owner, subject, executor), and the
 * case is allowed while the memorial is frozen, so a dispute can start a freeze.
 */
export async function openDisputeCase(
  actor: ServiceActor,
  input: OpenDisputeRequest,
  opts?: ServiceOpts,
): Promise<AuthorityCaseResponse> {
  return runMutation(actor, input, OpenDisputeRequestSchema, opts, {
    route: "authority_cases.dispute",
    auditAction: "authority_case.dispute",
    targetType: "authority_case",
  }, {
    resolveWorkspaceId: async (tx, v) => {
      const subject = await tx.selectFrom("subjects").select("workspace_id").where("id", "=", v.subjectId).executeTakeFirst();
      return subject?.workspace_id ?? null;
    },
    precheck: async (tx, audit) => {
      const subject = await tx.selectFrom("subjects").select("workspace_id").where("id", "=", input.subjectId).executeTakeFirst();
      if (!subject) throw new ServiceError("not_found", "subject_not_found");
      audit.setWorkspaceId(subject.workspace_id);
      await requireAbac(tx, actor.accountId, input.subjectId, "open_dispute", {
        action: "authority_case.dispute",
        targetType: "authority_case",
        targetId: null,
        traceId: actor.traceId,
        ...(actor.sessionFingerprint !== undefined ? { sessionFingerprint: actor.sessionFingerprint } : {}),
      });
    },
    body: async (tx, requestId, validated, audit) => {
      const subject = await tx.selectFrom("subjects").select(["workspace_id"]).where("id", "=", validated.subjectId).executeTakeFirstOrThrow();
      audit.setWorkspaceId(subject.workspace_id);
      const inserted = await tx
        .insertInto("authority_cases")
        .values({
          workspace_id: subject.workspace_id,
          subject_id: validated.subjectId,
          type: "DISPUTE",
          requester_id: actor.accountId,
          reason: validated.reason,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      return toCaseResponse(inserted, requestId);
    },
    idempotencyResponse: (r) => ({
      id: r.id,
      subjectId: r.subjectId,
      type: r.type,
      status: r.status,
      requestId: r.requestId,
    }),
    httpStatus: 201,
  });
}
