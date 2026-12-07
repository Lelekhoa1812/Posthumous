import { recordAdultAttestation } from "./adult";
import { createHash, randomBytes } from "node:crypto";
import {
  AcceptFamilyInvitationRequestSchema,
  AcceptInvitationRequestSchema,
  AcceptInvitationResponseSchema,
  CreateInvitationRequestSchema,
  CreateInvitationResponseSchema,
  FamilyInviteCreateRequestSchema,
  InvitationPreviewSchema,
  PeekInvitationRequestSchema,
  RevokeInvitationRequestSchema,
  type AcceptFamilyInvitationRequest,
  type AcceptInvitationRequest,
  type AcceptInvitationResponse,
  type CreateInvitationRequest,
  type CreateInvitationResponse,
  type FamilyInviteCreateRequest,
  type InvitationPreview,
  type PeekInvitationRequest,
  type RevokeInvitationRequest,
} from "@posthumous/contracts";
import { hasAcceptInvitationTableReturn, sql } from "@posthumous/db";
import { requireAbac } from "./abac-context";
import { runMutation } from "./execute";
import { assertStepUpFresh } from "./step-up";
import { ServiceError } from "./errors";
import type { ServiceActor, ServiceOpts } from "./types";

function tokenSha256(raw: string): string {
  return createHash("sha256").update(raw, "utf8").digest("hex");
}

async function subjectWorkspace(tx: import("@posthumous/db").Tx, subjectId: string): Promise<string> {
  const row = await tx.selectFrom("subjects").select("workspace_id").where("id", "=", subjectId).executeTakeFirst();
  if (!row) throw new ServiceError("not_found", "subject_not_found");
  return row.workspace_id;
}

/** A family link stays usable for at most 30 days. */
const MAX_INVITE_MS = 30 * 24 * 3_600_000;

export async function createFamilyInvitation(
  actor: ServiceActor,
  input: FamilyInviteCreateRequest,
  opts?: ServiceOpts,
): Promise<CreateInvitationResponse> {
  const validated = FamilyInviteCreateRequestSchema.parse(input);
  const ttlMs = Date.parse(validated.expiresAt) - Date.now();
  if (!(ttlMs > 0 && ttlMs <= MAX_INVITE_MS)) throw new ServiceError("invalid", "invitation_expiry_out_of_range");
  const { withActor } = await import("@posthumous/db");
  const workspaceId = await withActor(actor, (tx) => subjectWorkspace(tx, validated.subjectId));
  return runMutation(actor, input, FamilyInviteCreateRequestSchema, opts, {
    route: "invitations.create_family",
    auditAction: "invitation.create",
    targetType: "invitation",
    targetId: null,
    workspaceId,
    privilegedStepUp: true,
  }, {
    requireStepUp: assertStepUpFresh,
    precheck: async (tx) => {
      await requireAbac(tx, actor.accountId, validated.subjectId, "manage_access", {
        action: "invitation.create",
        targetType: "invitation",
        targetId: null,
        traceId: actor.traceId,
        ...(actor.sessionFingerprint !== undefined ? { sessionFingerprint: actor.sessionFingerprint } : {}),
      });
      if (validated.audienceId) {
        const aud = await tx
          .selectFrom("audiences")
          .select("id")
          .where("id", "=", validated.audienceId)
          .where("subject_id", "=", validated.subjectId)
          .where("status", "=", "ACTIVE")
          .executeTakeFirst();
        if (!aud) throw new ServiceError("not_found", "audience_not_found");
      }
    },
    body: async (tx, requestId, v) => {
      const subject = await tx
        .selectFrom("subjects")
        .select(["workspace_id"])
        .where("id", "=", v.subjectId)
        .executeTakeFirstOrThrow();
      const voiceActive = await tx
        .selectFrom("replicas")
        .select("id")
        .where("subject_id", "=", v.subjectId)
        .where("modality", "=", "VOICE")
        .where("state", "=", "ACTIVE")
        .executeTakeFirst();
      const grantText = v.allowTalk;
      const grantVoice = v.allowTalk && Boolean(voiceActive);
      const rawToken = randomBytes(32).toString("base64url");
      const inserted = await sql<{
        id: string;
        subject_id: string;
        role: string;
        expires_at: Date;
      }>`
        insert into invitations (
          workspace_id, subject_id, token_sha256, role, audience_id,
          invite_label, grant_memorial_text, grant_memorial_voice, expires_at, created_by
        )
        values (
          ${subject.workspace_id}, ${v.subjectId}, ${tokenSha256(rawToken)}, ${"VIEWER"},
          ${v.audienceId ?? null}, ${v.inviteLabel ?? null}, ${grantText}, ${grantVoice},
          ${new Date(v.expiresAt)}, ${actor.accountId}
        )
        returning id, subject_id, role, expires_at
      `.execute(tx);
      const row = inserted.rows[0]!;
      return CreateInvitationResponseSchema.parse({
        id: row.id,
        subjectId: row.subject_id,
        role: row.role,
        expiresAt: new Date(row.expires_at).toISOString(),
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

export async function peekInvitation(input: PeekInvitationRequest): Promise<InvitationPreview | null> {
  const validated = PeekInvitationRequestSchema.safeParse(input);
  if (!validated.success) return null;
  const hash = tokenSha256(validated.data.token);
  const { withAnonymous } = await import("@posthumous/db");
  const rows = await withAnonymous(async (tx) =>
    sql<{
      subject_display_name: string;
      keeper_display_name: string | null;
      voice_active: boolean;
      invite_label: string | null;
      expires_at: Date;
    }>`select * from app.peek_invitation(${hash})`.execute(tx),
  );
  const row = rows.rows[0];
  if (!row) return null;
  return InvitationPreviewSchema.parse({
    subjectDisplayName: row.subject_display_name,
    keeperDisplayName: row.keeper_display_name,
    voiceActive: row.voice_active,
    inviteLabel: row.invite_label,
    expiresAt: new Date(row.expires_at).toISOString(),
  });
}

export async function createInvitation(
  actor: ServiceActor,
  input: CreateInvitationRequest,
  opts?: ServiceOpts,
): Promise<CreateInvitationResponse> {
  const validatedInput = CreateInvitationRequestSchema.parse(input);
  const ttlMs = Date.parse(validatedInput.expiresAt) - Date.now();
  if (!(ttlMs > 0 && ttlMs <= MAX_INVITE_MS)) throw new ServiceError("invalid", "invitation_expiry_out_of_range");
  const { withActor } = await import("@posthumous/db");
  const workspaceId = await withActor(actor, (tx) => subjectWorkspace(tx, validatedInput.subjectId));
  return runMutation(actor, validatedInput, CreateInvitationRequestSchema, opts, {
    route: "invitations.create",
    auditAction: "invitation.create",
    targetType: "invitation",
    targetId: null,
    workspaceId,
    privilegedStepUp: true,
  }, {
    requireStepUp: assertStepUpFresh,
    precheck: async (tx) => {
      await requireAbac(tx, actor.accountId, validatedInput.subjectId, "manage_access", {
        action: "invitation.create",
        targetType: "invitation",
        targetId: null,
        traceId: actor.traceId,
        ...(actor.sessionFingerprint !== undefined ? { sessionFingerprint: actor.sessionFingerprint } : {}),
      });
      if (validatedInput.audienceId) {
        const aud = await tx
          .selectFrom("audiences")
          .select("id")
          .where("id", "=", validatedInput.audienceId)
          .where("subject_id", "=", validatedInput.subjectId)
          .where("status", "=", "ACTIVE")
          .executeTakeFirst();
        if (!aud) throw new ServiceError("not_found", "audience_not_found");
      }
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

/**
 * Cancels an unaccepted invitation link immediately. Intentionally stays outside email step-up so a keeper can
 * neutralise a mis-sent bearer link without delay, matching the immediate defensive kill switch on `suspendVoice`.
 */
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
    resolveWorkspaceId: async (tx, v) => {
      const inv = await tx.selectFrom("invitations").select(["workspace_id", "subject_id"]).where("id", "=", v.invitationId).executeTakeFirst();
      if (inv?.workspace_id) return inv.workspace_id;
      if (v.subjectId) {
        const subject = await tx.selectFrom("subjects").select("workspace_id").where("id", "=", v.subjectId).executeTakeFirst();
        return subject?.workspace_id ?? null;
      }
      return null;
    },
    precheck: async (tx, audit) => {
      const inv = await tx.selectFrom("invitations").selectAll().where("id", "=", input.invitationId).executeTakeFirst();
      if (!inv || (input.subjectId && inv.subject_id !== input.subjectId)) {
        throw new ServiceError("not_found", "invitation_not_found");
      }
      audit.setWorkspaceId(inv.workspace_id);
      await requireAbac(tx, actor.accountId, inv.subject_id, "open_dispute", {
        action: "invitation.revoke",
        targetType: "invitation",
        targetId: input.invitationId,
        traceId: actor.traceId,
        ...(actor.sessionFingerprint !== undefined ? { sessionFingerprint: actor.sessionFingerprint } : {}),
      });
    },
    body: async (tx, requestId, _validated, audit) => {
      const updated = await tx
        .updateTable("invitations")
        .set({ revoked_at: new Date() })
        .where("id", "=", input.invitationId)
        .returningAll()
        .executeTakeFirst();
      if (!updated) throw new ServiceError("not_found", "invitation_not_found");
      audit.setWorkspaceId(updated.workspace_id);
      const bumped = await sql<{ epoch: number | string }>`
        select app.bump_policy_epoch(${updated.subject_id}::uuid, ${"invitation.revoke"}) as epoch
      `.execute(tx);
      const epoch = bumped.rows[0]?.epoch !== undefined ? Number(bumped.rows[0].epoch) : null;
      audit.setPolicyEpoch(epoch);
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

function mapAcceptInvitationError(err: unknown): never {
  const pgErr = err as { code?: string; detail?: string; message?: string };
  if (pgErr.detail === "invitation_email_mismatch" || pgErr.message?.includes("invitation_email_mismatch")) {
    throw new ServiceError("forbidden", "invitation_email_mismatch");
  }
  if (pgErr.code === "22023") {
    throw new ServiceError("invalid", "invitation_not_valid");
  }
  throw err;
}

/** Most to least privileged, for the roles an invitation can grant. Mirrors the role arrays in the RLS policies. */
const ROLE_PRIVILEGE_ORDER = ["OWNER", "SUBJECT", "EXECUTOR", "REVIEWER", "CONTRIBUTOR", "VIEWER"] as const;

function mostPrivilegedRole(roles: readonly string[]): string | undefined {
  let best: string | undefined;
  let bestRank = Number.POSITIVE_INFINITY;
  for (const role of roles) {
    const rank = (ROLE_PRIVILEGE_ORDER as readonly string[]).indexOf(role);
    const effective = rank === -1 ? Number.POSITIVE_INFINITY - 1 : rank;
    if (best === undefined || effective < bestRank) {
      best = role;
      bestRank = effective;
    }
  }
  return best;
}

async function acceptTokenBody(
  tx: import("@posthumous/db").Tx,
  actor: ServiceActor,
  token: string,
  requestId: string,
  recordDisclosure?: { version: string },
) {
  const hash = tokenSha256(token);
  const returnsTable = await hasAcceptInvitationTableReturn(tx);

  let invitationId: string | undefined;
  let workspaceId: string | undefined;
  let subjectId: string | undefined;
  // Accepting adds the invitation's role as its own membership row (unique per role), so an account can already hold
  // a stronger role on this subject. The effective role is the most privileged active membership; the invitation role
  // is only the fallback when no row is read back.
  let invitationRole: string | undefined;

  if (returnsTable) {
    const res = await sql<{
      invitation_id: string;
      workspace_id: string;
      subject_id: string;
      role: string;
    }>`
      select invitation_id, workspace_id, subject_id, role
      from app.accept_invitation(${hash})
    `
      .execute(tx)
      .catch(mapAcceptInvitationError);
    const row = res.rows[0];
    if (!row) throw new ServiceError("invalid", "invitation_not_valid");
    invitationId = row.invitation_id;
    workspaceId = row.workspace_id;
    subjectId = row.subject_id;
    invitationRole = row.role;
  } else {
    const ws = await sql<{ id: string }>`select app.accept_invitation(${hash}) as id`
      .execute(tx)
      .catch(mapAcceptInvitationError);
    workspaceId = ws.rows[0]?.id;
    if (!workspaceId) throw new ServiceError("invalid", "invitation_not_valid");

    const subjectRow = await sql<{ subject_id: string }>`
      select app.accepted_invitation_subject(${hash}) as subject_id
    `.execute(tx);
    subjectId = subjectRow.rows[0]?.subject_id;
    if (!subjectId) throw new ServiceError("invalid", "invitation_not_valid");

    // Legacy signature returns no role: the membership read below is authoritative.
    invitationRole = "VIEWER";
  }

  const activeRoles = await tx
    .selectFrom("memberships")
    .select("role")
    .where("workspace_id", "=", workspaceId)
    .where("subject_id", "=", subjectId)
    .where("account_id", "=", actor.accountId)
    .where("status", "=", "ACTIVE")
    .execute();
  const role = mostPrivilegedRole(activeRoles.map((r) => r.role)) ?? invitationRole ?? "VIEWER";

  if (recordDisclosure) {
    await sql`
      select app.record_listener_disclosure(${subjectId}, ${recordDisclosure.version})
    `.execute(tx);
  }

  return AcceptInvitationResponseSchema.parse({
    ...(invitationId ? { invitationId } : {}),
    workspaceId,
    subjectId,
    role,
    requestId,
  });
}

export async function acceptFamilyInvitation(
  actor: ServiceActor,
  input: AcceptFamilyInvitationRequest,
  opts?: ServiceOpts,
): Promise<AcceptInvitationResponse> {
  return runMutation(actor, input, AcceptFamilyInvitationRequestSchema, opts, {
    route: "invitations.accept_family",
    auditAction: "invitation.accept",
    targetType: "invitation",
    skipSuccessAudit: true,
  }, {
    body: async (tx, requestId, validated) => {
      // The listener confirmed they are an adult on this form; ABAC refuses every action until that is recorded.
      await recordAdultAttestation(tx, actor.accountId);
      return acceptTokenBody(tx, actor, validated.token, requestId, { version: validated.disclosureVersion });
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
    body: async (tx, requestId) => acceptTokenBody(tx, actor, input.token, requestId),
    idempotencyResponse: (r) => ({
      invitationId: r.invitationId,
      workspaceId: r.workspaceId,
      subjectId: r.subjectId,
      role: r.role,
      requestId: r.requestId,
    }),
  });
}