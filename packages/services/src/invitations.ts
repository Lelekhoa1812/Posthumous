import { createHash, randomBytes } from "node:crypto";
import {
  AcceptInvitationRequestSchema,
  AcceptInvitationResponseSchema,
  CreateInvitationRequestSchema,
  CreateInvitationResponseSchema,
  RevokeInvitationRequestSchema,
  type AcceptInvitationRequest,
  type AcceptInvitationResponse,
  type CreateInvitationRequest,
  type CreateInvitationResponse,
  type RevokeInvitationRequest,
} from "@posthumous/contracts";
import { sql } from "@posthumous/db";
import { requireAbac } from "./abac-context.js";
import { runMutation } from "./execute.js";
import { ServiceError } from "./errors.js";
import type { ServiceActor, ServiceOpts } from "./types.js";

function tokenSha256(raw: string): string {
  return createHash("sha256").update(raw, "utf8").digest("hex");
}

async function subjectWorkspace(tx: import("@posthumous/db").Tx, subjectId: string): Promise<string> {
  const row = await tx.selectFrom("subjects").select("workspace_id").where("id", "=", subjectId).executeTakeFirst();
  if (!row) throw new ServiceError("not_found", "subject_not_found");
  return row.workspace_id;
}

export async function createInvitation(
  actor: ServiceActor,
  input: CreateInvitationRequest,
  opts?: ServiceOpts,
): Promise<CreateInvitationResponse> {
  const { withActor } = await import("@posthumous/db");
  const workspaceId = await withActor(actor, (tx) => subjectWorkspace(tx, input.subjectId));
  return runMutation(actor, input, CreateInvitationRequestSchema, opts, {
    route: "invitations.create",
    auditAction: "invitation.create",
    targetType: "invitation",
    targetId: null,
    workspaceId,
  }, {
    precheck: async (tx) => {
      await requireAbac(tx, actor.accountId, input.subjectId, "open_dispute", {
        action: "invitation.create",
        targetType: "invitation",
        targetId: null,
        traceId: actor.traceId,
      });
    },
    body: async (tx, requestId, validated) => {
      const subject = await tx.selectFrom("subjects").select(["workspace_id"]).where("id", "=", validated.subjectId).executeTakeFirstOrThrow();
      const rawToken = randomBytes(32).toString("base64url");
      const inserted = await tx
        .insertInto("invitations")
        .values({
          workspace_id: subject.workspace_id,
          subject_id: validated.subjectId,
          token_sha256: tokenSha256(rawToken),
          role: validated.role,
          audience_id: validated.audienceId ?? null,
          invited_email: validated.invitedEmail ?? null,
          expires_at: new Date(validated.expiresAt),
          created_by: actor.accountId,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      return CreateInvitationResponseSchema.parse({
        id: inserted.id,
        subjectId: inserted.subject_id,
        role: inserted.role,
        expiresAt: new Date(inserted.expires_at).toISOString(),
        token: rawToken,
        requestId,
      });
    },
    idempotencyResponse: (r) => ({
      id: r.id,
      subjectId: r.subjectId,
      role: r.role,
      expiresAt: r.expiresAt,
      requestId: r.requestId,
      tokenRedacted: true,
    }),
    httpStatus: 201,
  });
}

export async function revokeInvitation(
  actor: ServiceActor,
  input: RevokeInvitationRequest,
  opts?: ServiceOpts,
): Promise<CreateInvitationResponse> {
  return runMutation(actor, input, RevokeInvitationRequestSchema, opts, {
    route: "invitations.revoke",
    auditAction: "invitation.revoke",
    targetType: "invitation",
    targetId: input.invitationId,
  }, {
    precheck: async (tx) => {
      const inv = await tx.selectFrom("invitations").selectAll().where("id", "=", input.invitationId).executeTakeFirst();
      if (!inv) throw new ServiceError("not_found", "invitation_not_found");
      await requireAbac(tx, actor.accountId, inv.subject_id, "open_dispute", {
        action: "invitation.revoke",
        targetType: "invitation",
        targetId: input.invitationId,
        traceId: actor.traceId,
      });
    },
    body: async (tx, requestId) => {
      const updated = await tx
        .updateTable("invitations")
        .set({ revoked_at: new Date() })
        .where("id", "=", input.invitationId)
        .returningAll()
        .executeTakeFirst();
      if (!updated) throw new ServiceError("not_found", "invitation_not_found");
      return CreateInvitationResponseSchema.parse({
        id: updated.id,
        subjectId: updated.subject_id,
        role: updated.role,
        expiresAt: new Date(updated.expires_at).toISOString(),
        requestId,
      });
    },
    idempotencyResponse: (r) => ({ id: r.id, subjectId: r.subjectId, role: r.role, expiresAt: r.expiresAt, requestId: r.requestId }),
  });
}

export async function acceptInvitation(
  actor: ServiceActor,
  input: AcceptInvitationRequest,
  opts?: ServiceOpts,
): Promise<AcceptInvitationResponse> {
  return runMutation(actor, input, AcceptInvitationRequestSchema, opts, {
    route: "invitations.accept",
    auditAction: "invitation.accept",
    targetType: "invitation",
    skipSuccessAudit: true,
  }, {
    body: async (tx, requestId) => {
      const hash = tokenSha256(input.token);
      const ws = await sql<{ id: string }>`select app.accept_invitation(${hash}) as id`.execute(tx);
      const workspaceId = ws.rows[0]?.id;
      if (!workspaceId) throw new ServiceError("invalid", "invitation_not_valid");
      const membership = await tx
        .selectFrom("memberships")
        .select(["subject_id", "role"])
        .where("workspace_id", "=", workspaceId)
        .where("account_id", "=", actor.accountId)
        .where("subject_id", "is not", null)
        .orderBy("created_at", "desc")
        .executeTakeFirstOrThrow();
      return AcceptInvitationResponseSchema.parse({
        workspaceId,
        subjectId: membership.subject_id!,
        role: membership.role,
        requestId,
      });
    },
    idempotencyResponse: (r) => ({
      invitationId: r.invitationId,
      workspaceId: r.workspaceId,
      subjectId: r.subjectId,
      role: r.role,
      requestId: r.requestId,
    }),
  });
}