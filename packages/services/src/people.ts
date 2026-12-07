import { recordAdultAttestation } from "./adult";
import {
  AudienceListResponseSchema,
  AudienceSummarySchema,
  LISTENER_DISCLOSURE_VERSION,
  LeaveMemorialRequestSchema,
  LeaveMemorialResponseSchema,
  type LeaveMemorialRequest,
  type LeaveMemorialResponse,
  ListenerGateRequestSchema,
  ListenerGateResponseSchema,
  PeopleListRequestSchema,
  PeopleListResponseSchema,
  PersonGrantSummarySchema,
  PersonRowSchema,
  RecordListenerDisclosureRequestSchema,
  RemoveFromMemorialRequestSchema,
  StopTalkRequestSchema,
  type AudienceListResponse,
  type ListenerGateResponse,
  type PeopleListResponse,
  type RecordListenerDisclosureRequest,
} from "@posthumous/contracts";
import { sql } from "@posthumous/db";
import { requireAbac } from "./abac-context";
import { insertAuditOk } from "./audit";
import { runMutation, runRead } from "./execute";
import { assertStepUpFresh } from "./step-up";
import { ServiceError } from "./errors";
import type { ServiceActor, ServiceOpts } from "./types";

const STEWARD_ACTION = "open_dispute" as const;
const TALK_ACTIONS = ["MEMORIAL_TEXT", "MEMORIAL_VOICE"] as const;

async function requireSteward(
  tx: import("@posthumous/db").Tx,
  actor: ServiceActor,
  subjectId: string,
  meta: { action: string; traceId?: string },
) {
  await requireAbac(tx, actor.accountId, subjectId, STEWARD_ACTION, {
    action: meta.action,
    targetType: "subject",
    targetId: subjectId,
    traceId: meta.traceId,
    ...(actor.sessionFingerprint !== undefined ? { sessionFingerprint: actor.sessionFingerprint } : {}),
  });
}

async function resolveSubjectWorkspace(tx: import("@posthumous/db").Tx, subjectId: string): Promise<string | null> {
  const row = await tx.selectFrom("subjects").select("workspace_id").where("id", "=", subjectId).executeTakeFirst();
  return row?.workspace_id ?? null;
}

async function grantFlags(
  tx: import("@posthumous/db").Tx,
  subjectId: string,
  accountId: string,
): Promise<{ memorialText: boolean; memorialVoice: boolean }> {
  const rows = await tx
    .selectFrom("grants")
    .select("action")
    .where("subject_id", "=", subjectId)
    .where("grantee_account_id", "=", accountId)
    .where("revoked_at", "is", null)
    .where("action", "in", [...TALK_ACTIONS])
    .execute();
  const actions = new Set(rows.map((r) => r.action));
  return PersonGrantSummarySchema.parse({
    memorialText: actions.has("MEMORIAL_TEXT"),
    memorialVoice: actions.has("MEMORIAL_VOICE"),
  });
}

export async function listAudiences(actor: ServiceActor, subjectId: string): Promise<AudienceListResponse> {
  return runRead(actor, async ({ requestId, tx }) => {
    await requireSteward(tx, actor, subjectId, { action: "people.audiences", traceId: actor.traceId });
    const rows = await tx
      .selectFrom("audiences")
      .select(["id", "name"])
      .where("subject_id", "=", subjectId)
      .where("status", "=", "ACTIVE")
      .orderBy("name")
      .execute();
    return AudienceListResponseSchema.parse({
      items: rows.map((r) => AudienceSummarySchema.parse({ id: r.id, name: r.name })),
      requestId,
    });
  });
}

export async function listPeople(actor: ServiceActor, input: { subjectId: string }): Promise<PeopleListResponse> {
  const validated = PeopleListRequestSchema.parse(input);
  return runRead(actor, async ({ requestId, tx }) => {
    await requireSteward(tx, actor, validated.subjectId, { action: "people.list", traceId: actor.traceId });

    const audiences = await tx
      .selectFrom("audiences")
      .select(["id", "name"])
      .where("subject_id", "=", validated.subjectId)
      .where("status", "=", "ACTIVE")
      .execute();
    const audById = new Map(audiences.map((a) => [a.id, a.name]));

    const members = await tx
      .selectFrom("memberships")
      .innerJoin("accounts", "accounts.id", "memberships.account_id")
      .select([
        "memberships.id as membership_id",
        "memberships.account_id",
        "memberships.role",
        "accounts.display_name",
        "accounts.email",
      ])
      .where("memberships.subject_id", "=", validated.subjectId)
      .where("memberships.status", "=", "ACTIVE")
      .where("memberships.role", "=", "VIEWER")
      .execute();

    const audienceMember = await tx
      .selectFrom("audience_members")
      .innerJoin("audiences", "audiences.id", "audience_members.audience_id")
      .select(["audience_members.account_id", "audiences.name as audience_name"])
      .where("audiences.subject_id", "=", validated.subjectId)
      .where("audience_members.revoked_at", "is", null)
      .execute();
    const audForAccount = new Map(audienceMember.map((r) => [r.account_id, r.audience_name]));

    const pending = await sql<{
      id: string;
      invite_label: string | null;
      invited_email: string | null;
      audience_id: string | null;
      expires_at: Date;
      grant_memorial_text: boolean;
      grant_memorial_voice: boolean;
    }>`
      select id, invite_label, invited_email, audience_id, expires_at, grant_memorial_text, grant_memorial_voice
      from invitations
      where subject_id = ${validated.subjectId}
        and accepted_at is null
        and revoked_at is null
        and expires_at > now()
      order by created_at desc
    `.execute(tx);

    const memberRows = await Promise.all(
      members.map(async (m) => {
        const talk = await grantFlags(tx, validated.subjectId, m.account_id);
        return PersonRowSchema.parse({
          kind: "member",
          membershipId: m.membership_id,
          invitationId: null,
          accountId: m.account_id,
          displayName: m.display_name?.trim() || m.email || "Family guest",
          role: m.role,
          audienceName: audForAccount.get(m.account_id) ?? null,
          talk,
          inviteExpiresAt: null,
        });
      }),
    );

    const pendingRows = pending.rows.map((row) =>
      PersonRowSchema.parse({
        kind: "pending",
        membershipId: null,
        invitationId: row.id,
        accountId: null,
        displayName: row.invite_label?.trim() || "Invited guest",
        role: "VIEWER",
        audienceName: row.audience_id ? (audById.get(row.audience_id) ?? null) : null,
        talk: { memorialText: row.grant_memorial_text, memorialVoice: row.grant_memorial_voice },
        inviteExpiresAt: new Date(row.expires_at).toISOString(),
      }),
    );

    return PeopleListResponseSchema.parse({
      subjectId: validated.subjectId,
      items: [...pendingRows, ...memberRows],
      audiences: audiences.map((a) => AudienceSummarySchema.parse({ id: a.id, name: a.name })),
      requestId,
    });
  });
}

export async function stopTalk(actor: ServiceActor, input: { subjectId: string; membershipId: string }, opts?: ServiceOpts) {
  const validated = StopTalkRequestSchema.parse(input);
  return runMutation(actor, validated, StopTalkRequestSchema, opts, {
    route: "people.stop_talk",
    auditAction: "people.stop_talk",
    targetType: "membership",
    targetId: validated.membershipId,
    privilegedStepUp: true,
  }, {
    requireStepUp: assertStepUpFresh,
    resolveWorkspaceId: (tx, v) => resolveSubjectWorkspace(tx, v.subjectId),
    precheck: async (tx) => {
      await requireSteward(tx, actor, validated.subjectId, { action: "people.stop_talk", traceId: actor.traceId });
    },
    body: async (tx, requestId) => {
      const membership = await tx
        .selectFrom("memberships")
        .selectAll()
        .where("id", "=", validated.membershipId)
        .where("subject_id", "=", validated.subjectId)
        .where("status", "=", "ACTIVE")
        .executeTakeFirst();
      if (!membership) throw new ServiceError("not_found", "membership_not_found");
      const grants = await tx
        .selectFrom("grants")
        .select(["id"])
        .where("subject_id", "=", validated.subjectId)
        .where("grantee_account_id", "=", membership.account_id)
        .where("revoked_at", "is", null)
        .where("action", "in", [...TALK_ACTIONS])
        .forUpdate()
        .execute();
      for (const g of grants) {
        await tx.updateTable("grants").set({ revoked_at: new Date() }).where("id", "=", g.id).execute();
      }
      const epoch = await tx.selectFrom("subjects").select("policy_epoch").where("id", "=", validated.subjectId).executeTakeFirstOrThrow();
      return { membershipId: membership.id, revokedGrantCount: grants.length, policyEpoch: Number(epoch.policy_epoch), requestId };
    },
    idempotencyResponse: (r) => ({
      membershipId: r.membershipId,
      revokedGrantCount: r.revokedGrantCount,
      policyEpoch: r.policyEpoch,
      requestId: r.requestId,
    }),
  });
}

export async function removeFromMemorial(
  actor: ServiceActor,
  input: { subjectId: string; membershipId: string },
  opts?: ServiceOpts,
) {
  const validated = RemoveFromMemorialRequestSchema.parse(input);
  return runMutation(actor, validated, RemoveFromMemorialRequestSchema, opts, {
    route: "people.remove",
    auditAction: "people.remove",
    targetType: "membership",
    targetId: validated.membershipId,
    privilegedStepUp: true,
  }, {
    requireStepUp: assertStepUpFresh,
    resolveWorkspaceId: (tx, v) => resolveSubjectWorkspace(tx, v.subjectId),
    precheck: async (tx) => {
      await requireSteward(tx, actor, validated.subjectId, { action: "people.remove", traceId: actor.traceId });
    },
    body: async (tx, requestId) => {
      const membership = await tx
        .selectFrom("memberships")
        .selectAll()
        .where("id", "=", validated.membershipId)
        .where("subject_id", "=", validated.subjectId)
        .where("status", "=", "ACTIVE")
        .forUpdate()
        .executeTakeFirst();
      if (!membership) throw new ServiceError("not_found", "membership_not_found");

      await tx
        .updateTable("grants")
        .set({ revoked_at: new Date() })
        .where("subject_id", "=", validated.subjectId)
        .where("grantee_account_id", "=", membership.account_id)
        .where("revoked_at", "is", null)
        .execute();

      await tx
        .updateTable("audience_members")
        .set({ revoked_at: new Date() })
        .where("account_id", "=", membership.account_id)
        .where("workspace_id", "=", membership.workspace_id)
        .where("revoked_at", "is", null)
        .where("audience_id", "in", (eb) =>
          eb
            .selectFrom("audiences")
            .select("id")
            .where("subject_id", "=", validated.subjectId)
            .where("workspace_id", "=", membership.workspace_id),
        )
        .execute();

      await tx.updateTable("memberships").set({ status: "REVOKED", revoked_at: new Date() }).where("id", "=", membership.id).execute();

      const epoch = await tx.selectFrom("subjects").select("policy_epoch").where("id", "=", validated.subjectId).executeTakeFirstOrThrow();
      return { membershipId: membership.id, policyEpoch: Number(epoch.policy_epoch), requestId };
    },
    idempotencyResponse: (r) => ({ membershipId: r.membershipId, policyEpoch: r.policyEpoch, requestId: r.requestId }),
  });
}

/**
 * The caller leaves a memorial they were invited to: their seats, grants and audience places for this subject are
 * revoked in one transaction by `app.leave_memorial` (0034), whose triggers bump policy_epoch and end their talk
 * sessions. A steward (OWNER, SUBJECT, EXECUTOR) gets `steward_cannot_leave`.
 */
export async function leaveMemorial(actor: ServiceActor, input: LeaveMemorialRequest, opts?: ServiceOpts): Promise<LeaveMemorialResponse> {
  const validated = LeaveMemorialRequestSchema.parse(input);
  return runMutation(actor, validated, LeaveMemorialRequestSchema, opts, {
    route: "people.leave",
    auditAction: "people.leave",
    targetType: "subject",
    targetId: validated.subjectId,
    // Record the workspace-scoped OK audit inside body BEFORE app.leave_memorial revokes the caller's last seat
    // (audit_events INSERT RLS requires app.is_member(workspace_id)). If app.leave_memorial fails, the tx rolls back.
    skipSuccessAudit: true,
  }, {
    resolveWorkspaceId: (tx, v) => resolveSubjectWorkspace(tx, v.subjectId),
    body: async (tx, requestId, v, audit) => {
      const ws = await resolveSubjectWorkspace(tx, v.subjectId);
      if (ws) {
        audit.setWorkspaceId(ws);
        await insertAuditOk(tx, actor.accountId, {
          workspaceId: ws,
          action: "people.leave",
          targetType: "subject",
          targetId: v.subjectId,
          traceId: actor.traceId,
        });
      }
      const result = await sql<{ seats: number }>`select app.leave_memorial(${v.subjectId}) as seats`.execute(tx).catch((err: unknown) => {
        const code = (err as { code?: string }).code;
        if (code === "22023") throw new ServiceError("conflict", "steward_cannot_leave");
        if (code === "42501") throw new ServiceError("not_found", "subject_not_found");
        throw err;
      });
      return LeaveMemorialResponseSchema.parse({ subjectId: v.subjectId, seatsLeft: Number(result.rows[0]?.seats ?? 0), requestId });
    },
    idempotencyResponse: (r) => r,
  });
}

export async function getListenerGate(actor: ServiceActor, input: { subjectId: string }): Promise<ListenerGateResponse> {
  const validated = ListenerGateRequestSchema.parse(input);
  return runRead(actor, async ({ requestId, tx }) => {
    const member = await tx
      .selectFrom("memberships")
      .select("id")
      .where("subject_id", "=", validated.subjectId)
      .where("account_id", "=", actor.accountId)
      .where("status", "=", "ACTIVE")
      .executeTakeFirst();
    if (!member) throw new ServiceError("not_found", "subject_not_found");

    const disclosure = await sql<{ policy_version: string }>`
      select policy_version from listener_disclosures
      where subject_id = ${validated.subjectId} and account_id = ${actor.accountId}
    `.execute(tx);

    const voice = await tx
      .selectFrom("replicas")
      .select("id")
      .where("subject_id", "=", validated.subjectId)
      .where("modality", "=", "VOICE")
      .where("state", "=", "ACTIVE")
      .executeTakeFirst();

    const accepted = disclosure.rows[0]?.policy_version === LISTENER_DISCLOSURE_VERSION;
    return ListenerGateResponseSchema.parse({
      subjectId: validated.subjectId,
      needsDisclosure: !accepted,
      disclosureVersion: LISTENER_DISCLOSURE_VERSION,
      voiceActive: Boolean(voice),
      requestId,
    });
  });
}

export async function recordListenerDisclosure(
  actor: ServiceActor,
  input: RecordListenerDisclosureRequest,
  opts?: ServiceOpts,
) {
  const validated = RecordListenerDisclosureRequestSchema.parse(input);
  return runMutation(actor, validated, RecordListenerDisclosureRequestSchema, opts, {
    route: "people.disclosure.record",
    auditAction: "listener.disclosure",
    targetType: "subject",
    targetId: validated.subjectId,
  }, {
    resolveWorkspaceId: (tx, v) => resolveSubjectWorkspace(tx, v.subjectId),
    precheck: async (tx) => {
      const member = await tx
        .selectFrom("memberships")
        .select("id")
        .where("subject_id", "=", validated.subjectId)
        .where("account_id", "=", actor.accountId)
        .where("status", "=", "ACTIVE")
        .executeTakeFirst();
      if (!member) throw new ServiceError("forbidden", "role_insufficient");
    },
    body: async (tx, requestId, v, audit) => {
      const subject = await tx.selectFrom("subjects").select(["workspace_id"]).where("id", "=", v.subjectId).executeTakeFirstOrThrow();
      audit.setWorkspaceId(subject.workspace_id);
      await recordAdultAttestation(tx, actor.accountId);
      await sql`select app.record_listener_disclosure(${v.subjectId}, ${v.disclosureVersion})`.execute(tx);
      return { subjectId: v.subjectId, disclosureVersion: v.disclosureVersion, requestId };
    },
    idempotencyResponse: (r) => r,
  });
}