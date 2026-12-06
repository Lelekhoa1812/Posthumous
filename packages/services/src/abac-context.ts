import type {
  AbacAction,
  ConsentDecision,
  ConsentPurpose,
  FeatureFlags,
  GrantAction,
  MembershipRole,
  SubjectLifecycleState,
} from "@posthumous/contracts";
import { loadLimits } from "@posthumous/contracts";
import type { AbacContext, Actor, LiveGrant, Resource } from "@posthumous/core";
import { decide } from "@posthumous/core";
import { hasSubjectConsentStatesFn, sql, type Tx } from "@posthumous/db";
import { ServiceError } from "./errors";

export async function loadSubject(tx: Tx, subjectId: string) {
  return tx.selectFrom("subjects").selectAll().where("id", "=", subjectId).executeTakeFirst();
}

export async function buildAbacBundle(
  tx: Tx,
  accountId: string,
  subjectId: string,
): Promise<{ actor: Actor; resource: Resource; context: AbacContext } | null> {
  const subject = await loadSubject(tx, subjectId);
  if (!subject) return null;

  const account = await tx
    .selectFrom("accounts")
    .select(["adult_attested_at"])
    .where("id", "=", accountId)
    .executeTakeFirstOrThrow();

  const memberships = await tx
    .selectFrom("memberships")
    .select(["role", "subject_id"])
    .where("workspace_id", "=", subject.workspace_id)
    .where("account_id", "=", accountId)
    .where("status", "=", "ACTIVE")
    .execute();

  const roles = memberships
    .filter((m) => m.subject_id === null || m.subject_id === subjectId)
    .map((m) => m.role as MembershipRole);

  let consentRows: Array<{ purpose: string; state: string }> = await tx
    .selectFrom("consent_state")
    .select(["purpose", "state"])
    .where("subject_id", "=", subjectId)
    .execute();
  const hasDirectConsentRead = roles.some(
    (r) => r === "OWNER" || r === "SUBJECT" || r === "EXECUTOR" || r === "TRUST_OPERATOR",
  );
  if (
    consentRows.length === 0 &&
    roles.length > 0 &&
    !hasDirectConsentRead &&
    typeof hasSubjectConsentStatesFn === "function" &&
    (await hasSubjectConsentStatesFn(tx))
  ) {
    const res = await sql<{ purpose: string; state: string }>`
      select purpose, state from app.subject_consent_states(${subjectId}::uuid)
    `.execute(tx);
    consentRows = res.rows;
  }
  const consent: Partial<Record<ConsentPurpose, ConsentDecision>> = {};
  for (const row of consentRows) consent[row.purpose as ConsentPurpose] = row.state as ConsentDecision;

  const grantRows = await tx
    .selectFrom("grants")
    .selectAll()
    .where("subject_id", "=", subjectId)
    .where("grantee_account_id", "=", accountId)
    .execute();

  const grants: LiveGrant[] = grantRows.map((g) => ({
    action: g.action as GrantAction,
    granteeAccountId: g.grantee_account_id,
    audienceId: g.audience_id,
    validFrom: new Date(g.valid_from).toISOString(),
    expiresAt: g.expires_at ? new Date(g.expires_at).toISOString() : null,
    revokedAt: g.revoked_at ? new Date(g.revoked_at).toISOString() : null,
  }));

  const audiences = await tx
    .selectFrom("audience_members")
    .select("audience_id")
    .where("workspace_id", "=", subject.workspace_id)
    .where("account_id", "=", accountId)
    .where("revoked_at", "is", null)
    .execute();

  const flags: FeatureFlags = loadLimits().flags;

  return {
    actor: {
      accountId,
      kind: "human",
      roles,
      adultAttested: account.adult_attested_at != null,
      mfa: roles.includes("TRUST_OPERATOR"),
    },
    resource: {
      workspaceId: subject.workspace_id,
      subjectId,
      ownerAccountId: subject.owner_account_id ?? undefined,
    },
    context: {
      now: new Date().toISOString(),
      subjectState: subject.lifecycle_state as SubjectLifecycleState,
      consent,
      grants,
      audienceIds: audiences.map((a) => a.audience_id),
      flags,
      deceasedWithoutPriorAuthorization: subject.deceased_attested_at != null,
    },
  };
}

export async function requireAbac(
  tx: Tx,
  accountId: string,
  subjectId: string,
  action: AbacAction,
  audit: { action: string; targetType: string; targetId: string | null; traceId?: string },
  contextPatch?: Partial<AbacContext>,
): Promise<{ workspaceId: string; policyEpoch: number }> {
  const bundle = await buildAbacBundle(tx, accountId, subjectId);
  if (!bundle) throw new ServiceError("not_found", "subject_not_found");
  const context = { ...bundle.context, ...contextPatch };
  const decision = decide(bundle.actor, action, bundle.resource, context);
  if (!decision.allow) throw new ServiceError("forbidden", decision.reason);
  const subject = await loadSubject(tx, subjectId);
  return { workspaceId: bundle.resource.workspaceId, policyEpoch: Number(subject?.policy_epoch ?? 0) };
}