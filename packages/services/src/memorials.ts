import {
  CreateMemorialRequestSchema,
  GetSubjectRequestSchema,
  MemorialListResponseSchema,
  MemorialSummarySchema,
  type CreateMemorialRequest,
  type GetSubjectRequest,
  type MembershipRole,
  type MemorialListResponse,
  type MemorialRole,
  type MemorialSummary,
  type ReplicaState,
  type SubjectLifecycleState,
} from "@posthumous/contracts";
import { isTransitionOk, transition } from "@posthumous/core";
import { sql, type Tx } from "@posthumous/db";
import { requireAbac } from "./abac-context";
import { ServiceError } from "./errors";
import { runMutation, runRead } from "./execute";
import type { ServiceActor, ServiceOpts } from "./types";

const ROLE_ORDER: MembershipRole[] = ["SUBJECT", "OWNER", "EXECUTOR", "CONTRIBUTOR", "REVIEWER", "VIEWER", "TRUST_OPERATOR"];

function productRole(roles: MembershipRole[]): MemorialRole {
  const top = ROLE_ORDER.find((r) => roles.includes(r));
  switch (top) {
    case "SUBJECT":
      return "self";
    case "OWNER":
      return "keeper";
    case "EXECUTOR":
      return "executor";
    case "CONTRIBUTOR":
      return "contributor";
    case "REVIEWER":
      return "reviewer";
    case "TRUST_OPERATOR":
      return "operator";
    default:
      return "listener";
  }
}

const VOICE_STATE_RANK: Record<string, number> = {
  ACTIVE: 0,
  APPROVED: 1,
  VALIDATING: 2,
  PROVISIONING: 3,
  ELIGIBILITY_PENDING: 4,
  SUSPENDED: 5,
  FAILED: 6,
  DISABLED: 7,
  DELETING: 8,
};

async function summaries(tx: Tx, accountId: string, subjectId?: string): Promise<MemorialSummary[]> {
  let q = tx
    .selectFrom("subjects")
    .innerJoin("memberships", "memberships.workspace_id", "subjects.workspace_id")
    .select([
      "subjects.id as id",
      "subjects.workspace_id as workspace_id",
      "subjects.display_name as display_name",
      "subjects.locale as locale",
      "subjects.lifecycle_state as lifecycle_state",
      "subjects.deceased_attested_at as deceased_attested_at",
      "subjects.created_at as created_at",
      "memberships.role as role",
      "memberships.subject_id as membership_subject_id",
    ])
    .where("memberships.account_id", "=", accountId)
    .where("memberships.status", "=", "ACTIVE")
    .where("subjects.lifecycle_state", "<>", "DELETED");
  if (subjectId) q = q.where("subjects.id", "=", subjectId);
  const rows = await q.orderBy("subjects.created_at", "desc").execute();

  const bySubject = new Map<string, { row: (typeof rows)[number]; roles: Set<MembershipRole> }>();
  for (const r of rows) {
    if (r.membership_subject_id !== null && r.membership_subject_id !== r.id) continue;
    const entry = bySubject.get(r.id) ?? { row: r, roles: new Set<MembershipRole>() };
    entry.roles.add(r.role as MembershipRole);
    bySubject.set(r.id, entry);
  }
  if (bySubject.size === 0) return [];

  const replicas = await tx
    .selectFrom("replicas")
    .select(["subject_id", "state"])
    .where("subject_id", "in", [...bySubject.keys()])
    .where("modality", "=", "VOICE")
    .where("state", "<>", "DELETED")
    .execute();
  const voice = new Map<string, string>();
  for (const r of replicas) {
    const cur = voice.get(r.subject_id);
    if (!cur || (VOICE_STATE_RANK[r.state] ?? 99) < (VOICE_STATE_RANK[cur] ?? 99)) voice.set(r.subject_id, r.state);
  }

  return [...bySubject.values()].map(({ row, roles }) => {
    const list = [...roles];
    const deceased = row.deceased_attested_at != null;
    return MemorialSummarySchema.parse({
      subjectId: row.id,
      workspaceId: row.workspace_id,
      displayName: row.display_name,
      locale: row.locale,
      lifecycleState: row.lifecycle_state,
      deceasedAttested: deceased,
      role: productRole(list),
      roles: list,
      canManage: list.includes("SUBJECT") || (list.includes("OWNER") && deceased),
      voiceState: (voice.get(row.id) as ReplicaState | undefined) ?? null,
      createdAt: new Date(row.created_at).toISOString(),
    });
  });
}

export async function listMemorials(actor: ServiceActor): Promise<MemorialListResponse> {
  return runRead(actor, async ({ requestId, tx }) =>
    MemorialListResponseSchema.parse({ items: await summaries(tx, actor.accountId), requestId }),
  );
}

export async function getMemorial(actor: ServiceActor, input: GetSubjectRequest): Promise<MemorialSummary & { requestId: string }> {
  const validated = GetSubjectRequestSchema.parse(input);
  return runRead(actor, async ({ requestId, tx }) => {
    const [found] = await summaries(tx, actor.accountId, validated.subjectId);
    if (!found) throw new ServiceError("not_found", "subject_not_found");
    return { ...found, requestId };
  });
}

/**
 * Creates the family workspace and the memorial subject in one transaction. For someone who has died the owner's
 * statement is recorded as the death attestation (ADR 0008); for a living adult the account takes the subject
 * seat and enrols, so consent stays with the person.
 */
export async function createMemorial(
  actor: ServiceActor,
  input: CreateMemorialRequest,
  opts?: ServiceOpts,
): Promise<MemorialSummary & { requestId: string }> {
  return runMutation(actor, input, CreateMemorialRequestSchema, opts, {
    route: "memorials.create",
    auditAction: "memorial.create",
    targetType: "subject",
  }, {
    body: async (tx, requestId, validated) => {
      await tx
        .updateTable("accounts")
        .set({ adult_attested_at: sql<Date>`coalesce(adult_attested_at, now())` })
        .where("id", "=", actor.accountId)
        .execute();
      const ws = await sql<{ id: string }>`select app.create_workspace(${validated.displayName}) as id`.execute(tx);
      const workspaceId = ws.rows[0]?.id;
      if (!workspaceId) throw new Error("create_workspace_failed");
      const acct = await tx.selectFrom("accounts").select("oidc_issuer").where("id", "=", actor.accountId).executeTakeFirstOrThrow();
      const subject = await tx
        .insertInto("subjects")
        .values({
          workspace_id: workspaceId,
          display_name: validated.displayName,
          locale: validated.locale,
          owner_account_id: actor.accountId,
          is_fixture: acct.oidc_issuer === "fixture",
          lifecycle_state: "DRAFT",
        })
        .returning(["id"])
        .executeTakeFirstOrThrow();

      if (validated.kind === "deceased") {
        await tx
          .updateTable("subjects")
          .set({ deceased_attested_at: sql<Date>`now()`, deceased_attested_by: actor.accountId })
          .where("id", "=", subject.id)
          .execute();
        await sql`select app.bump_policy_epoch(${subject.id}::uuid, ${"subject.death_attested"})`.execute(tx);
      } else {
        await tx
          .insertInto("memberships")
          .values({
            workspace_id: workspaceId,
            account_id: actor.accountId,
            role: "SUBJECT",
            subject_id: subject.id,
            status: "ACTIVE",
            granted_by: actor.accountId,
          })
          .execute();
        await requireAbac(tx, actor.accountId, subject.id, "manage_consent", {
          action: "memorial.create",
          targetType: "subject",
          targetId: subject.id,
          traceId: actor.traceId,
        });
        const next = transition("subject", "DRAFT", "enroll", {});
        if (!isTransitionOk(next)) throw new ServiceError("conflict", next.reason);
        await tx
          .updateTable("subjects")
          .set({ lifecycle_state: next.to as SubjectLifecycleState })
          .where("id", "=", subject.id)
          .execute();
      }

      const [summary] = await summaries(tx, actor.accountId, subject.id);
      if (!summary) throw new ServiceError("not_found", "subject_not_found");
      return { ...summary, id: subject.id, requestId };
    },
    idempotencyResponse: (r) => ({ subjectId: r.subjectId, workspaceId: r.workspaceId, requestId: r.requestId }),
  });
}
