import {
  ListMembersRequestSchema,
  MemberListResponseSchema,
  MemberResponseSchema,
  RevokeMembershipRequestSchema,
  type ListMembersRequest,
  type MemberListResponse,
  type MemberResponse,
  type RevokeMembershipRequest,
} from "@posthumous/contracts";
import { requireAbac } from "./abac-context";
import { runMutation, runRead } from "./execute";
import { assertStepUpFresh } from "./step-up";
import { ServiceError } from "./errors";
import type { ServiceActor, ServiceOpts } from "./types";

export async function revokeMembership(
  actor: ServiceActor,
  input: RevokeMembershipRequest,
  opts?: ServiceOpts,
): Promise<MemberResponse> {
  return runMutation(actor, input, RevokeMembershipRequestSchema, opts, {
    route: "memberships.revoke",
    auditAction: "membership.revoke",
    targetType: "membership",
    targetId: input.membershipId,
    privilegedStepUp: true,
  }, {
    requireStepUp: assertStepUpFresh,
    resolveWorkspaceId: async (tx, v) => {
      const row = await tx.selectFrom("memberships").select("workspace_id").where("id", "=", v.membershipId).executeTakeFirst();
      return row?.workspace_id ?? null;
    },
    precheck: async (tx, audit) => {
      const row = await tx.selectFrom("memberships").selectAll().where("id", "=", input.membershipId).executeTakeFirst();
      if (!row) throw new ServiceError("not_found", "membership_not_found");
      audit.setWorkspaceId(row.workspace_id);
      if (!row.subject_id) throw new ServiceError("invalid", "workspace_membership");
      await requireAbac(tx, actor.accountId, row.subject_id, "open_dispute", {
        action: "membership.revoke",
        targetType: "membership",
        targetId: input.membershipId,
        traceId: actor.traceId,
        ...(actor.sessionFingerprint !== undefined ? { sessionFingerprint: actor.sessionFingerprint } : {}),
      });
    },
    body: async (tx, requestId, _validated, audit) => {
      const updated = await tx
        .updateTable("memberships")
        .set({ status: "REVOKED" })
        .where("id", "=", input.membershipId)
        .returningAll()
        .executeTakeFirst();
      if (!updated) throw new ServiceError("not_found", "membership_not_found");
      audit.setWorkspaceId(updated.workspace_id);
      return MemberResponseSchema.parse({
        id: updated.id,
        accountId: updated.account_id,
        role: updated.role,
        status: updated.status,
        subjectId: updated.subject_id,
        requestId,
      });
    },
    idempotencyResponse: (r) => ({ id: r.id, accountId: r.accountId, status: r.status, requestId: r.requestId }),
  });
}

export async function listMembers(actor: ServiceActor, input: ListMembersRequest): Promise<MemberListResponse> {
  const validated = ListMembersRequestSchema.parse(input);
  return runRead(actor, async ({ requestId, tx }) => {
    const rows = await tx
      .selectFrom("memberships")
      .selectAll()
      .where("subject_id", "=", validated.subjectId)
      .where("status", "=", "ACTIVE")
      .execute();
    return MemberListResponseSchema.parse({
      items: rows.map((row) =>
        MemberResponseSchema.omit({ requestId: true }).parse({
          id: row.id,
          accountId: row.account_id,
          role: row.role,
          status: row.status,
          subjectId: row.subject_id,
        }),
      ),
      requestId,
    });
  });
}