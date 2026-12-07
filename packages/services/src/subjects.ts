import {
  CreateSubjectRequestSchema,
  GetSubjectRequestSchema,
  SubjectResponseSchema,
  TransitionSubjectRequestSchema,
  type AbacAction,
  type CreateSubjectRequest,
  type GetSubjectRequest,
  type SubjectEvent,
  type SubjectLifecycleState,
  type SubjectResponse,
  type TransitionSubjectRequest,
} from "@posthumous/contracts";
import { isTransitionOk, transition } from "@posthumous/core";
import { requireAbac } from "./abac-context";
import { runMutation, runRead } from "./execute";
import { assertStepUpFresh } from "./step-up";
import { ServiceError } from "./errors";
import type { ServiceActor, ServiceOpts } from "./types";

export function toSubjectResponse(row: {
  id: string;
  workspace_id: string;
  owner_account_id: string | null;
  lifecycle_state: string;
  frozen_from_state: string | null;
  display_name: string;
  locale: string;
  active_snapshot_id: string | null;
  policy_epoch: bigint | number;
}, requestId: string): SubjectResponse {
  return SubjectResponseSchema.parse({
    id: row.id,
    workspaceId: row.workspace_id,
    ownerAccountId: row.owner_account_id,
    lifecycleState: row.lifecycle_state,
    frozenFromState: row.frozen_from_state,
    displayName: row.display_name,
    locale: row.locale,
    activeSnapshotId: row.active_snapshot_id,
    policyEpoch: Number(row.policy_epoch),
    requestId,
  });
}

export async function createSubject(
  actor: ServiceActor,
  input: CreateSubjectRequest,
  opts?: ServiceOpts,
): Promise<SubjectResponse> {
  return runMutation(actor, input, CreateSubjectRequestSchema, opts, {
    route: "subjects.create",
    auditAction: "subject.create",
    targetType: "subject",
    workspaceId: input.workspaceId,
  }, {
    precheck: async (tx) => {
      const owner = await tx
        .selectFrom("memberships")
        .select("id")
        .where("workspace_id", "=", input.workspaceId)
        .where("account_id", "=", actor.accountId)
        .where("role", "=", "OWNER")
        .where("status", "=", "ACTIVE")
        .executeTakeFirst();
      if (!owner) throw new ServiceError("forbidden", "role_insufficient");
    },
    body: async (tx, requestId, validated) => {
      const acct = await tx.selectFrom("accounts").select("oidc_issuer").where("id", "=", actor.accountId).executeTakeFirstOrThrow();
      const isFixture = acct.oidc_issuer === "fixture";
      const inserted = await tx
        .insertInto("subjects")
        .values({
          workspace_id: validated.workspaceId,
          display_name: validated.displayName,
          locale: validated.locale,
          owner_account_id: actor.accountId,
          is_fixture: isFixture,
          lifecycle_state: "DRAFT",
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      return toSubjectResponse(inserted, requestId);
    },
    idempotencyResponse: (r) => ({
      id: r.id,
      workspaceId: r.workspaceId,
      lifecycleState: r.lifecycleState,
      policyEpoch: r.policyEpoch,
      requestId: r.requestId,
    }),
  });
}

export async function getSubject(actor: ServiceActor, input: GetSubjectRequest): Promise<SubjectResponse> {
  const validated = GetSubjectRequestSchema.parse(input);
  return runRead(actor, async ({ requestId, tx }) => {
    const row = await tx.selectFrom("subjects").selectAll().where("id", "=", validated.subjectId).executeTakeFirst();
    if (!row) throw new ServiceError("not_found", "subject_not_found");
    return toSubjectResponse(row, requestId);
  });
}

/** `null` marks events that only a durable job may apply. */
export const SUBJECT_EVENT_ACTIONS: Record<SubjectEvent, AbacAction | null> = {
  enroll: "manage_consent",
  start_capture: "capture",
  mark_review_ready: "capture",
  seal: "capture",
  revise: "capture",
  request_activation: "request_activation",
  reject_activation: "review_activation",
  activate: "activate_memorial",
  freeze: "freeze",
  restore: "restore",
  request_deletion: "erase",
  confirm_deleted: null,
  open_posthumous: "open_posthumous",
};

export async function transitionSubject(
  actor: ServiceActor,
  input: TransitionSubjectRequest,
  opts?: ServiceOpts,
): Promise<SubjectResponse> {
  return runMutation(actor, input, TransitionSubjectRequestSchema, opts, {
    route: "subjects.transition",
    auditAction: "subject.lifecycle",
    targetType: "subject",
    targetId: input.subjectId,
    privilegedStepUp: true,
  }, {
    requireStepUp: assertStepUpFresh,
    resolveWorkspaceId: async (tx, v) => {
      const row = await tx.selectFrom("subjects").select("workspace_id").where("id", "=", v.subjectId).executeTakeFirst();
      return row?.workspace_id ?? null;
    },
    precheck: async (tx) => {
      const action = SUBJECT_EVENT_ACTIONS[input.event];
      if (!action) throw new ServiceError("forbidden", "job_only_event");
      await requireAbac(tx, actor.accountId, input.subjectId, action, {
        action: "subject.lifecycle",
        targetType: "subject",
        targetId: input.subjectId,
        traceId: actor.traceId,
        ...(actor.sessionFingerprint !== undefined ? { sessionFingerprint: actor.sessionFingerprint } : {}),
      });
    },
    body: async (tx, requestId, validated) => {
      const current = await tx
        .selectFrom("subjects")
        .select(["lifecycle_state", "frozen_from_state", "deceased_attested_at"])
        .where("id", "=", validated.subjectId)
        .forUpdate()
        .executeTakeFirst();
      if (!current) throw new ServiceError("not_found", "subject_not_found");
      const next = transition("subject", current.lifecycle_state, validated.event, {
        frozenFromState: current.frozen_from_state ?? undefined,
        deathAttested: current.deceased_attested_at != null,
      });
      if (!isTransitionOk(next)) throw new ServiceError("conflict", next.reason);
      const updated = await tx
        .updateTable("subjects")
        .set({ lifecycle_state: next.to as SubjectLifecycleState })
        .where("id", "=", validated.subjectId)
        .returningAll()
        .executeTakeFirst();
      if (!updated) throw new ServiceError("not_found", "subject_not_found");
      return toSubjectResponse(updated, requestId);
    },
    idempotencyResponse: (r) => ({
      id: r.id,
      lifecycleState: r.lifecycleState,
      policyEpoch: r.policyEpoch,
      requestId: r.requestId,
    }),
  });
}