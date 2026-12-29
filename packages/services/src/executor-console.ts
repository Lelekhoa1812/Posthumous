import { decide, type AbacContext, type Actor, type Resource } from "@posthumous/core";
import { buildAbacBundle, requireAbac } from "./abac-context";
import { ServiceError } from "./errors";
import { runRead } from "./execute";
import { isStewardRole } from "./persona-studio";
import type { ServiceActor } from "./types";

export type GrantStatus = "PENDING" | "ACTIVE" | "EXPIRED" | "REVOKED";

export type GrantRowInput = {
  action: string;
  granteeAccountId: string;
  audienceId: string | null;
  validFrom: string;
  expiresAt: string | null;
  revokedAt: string | null;
};

/** Status of one grant at `now`. Revocation wins over expiry; a grant not yet valid is PENDING. */
export function grantStatus(
  g: Pick<GrantRowInput, "validFrom" | "expiresAt" | "revokedAt">,
  now: Date,
): GrantStatus {
  if (g.revokedAt) return "REVOKED";
  if (g.expiresAt && new Date(g.expiresAt).getTime() <= now.getTime()) return "EXPIRED";
  if (new Date(g.validFrom).getTime() > now.getTime()) return "PENDING";
  return "ACTIVE";
}

export type GrantView = {
  action: string;
  audienceId: string | null;
  validFrom: string;
  expiresAt: string | null;
  status: GrantStatus;
};

/**
 * What a steward may see about a grant. The grantee account id is dropped here, so the console shows what is
 * shared and its state, never which account holds it.
 */
export function toGrantView(g: GrantRowInput, now: Date): GrantView {
  return {
    action: g.action,
    audienceId: g.audienceId,
    validFrom: g.validFrom,
    expiresAt: g.expiresAt,
    status: grantStatus(g, now),
  };
}

/**
 * Which lifecycle buttons to offer. The policy decides: today only the subject (or a trust operator) may
 * freeze, and only a trust operator with MFA may restore. The route runs the same check again, with step-up.
 */
export function lifecycleControls(actor: Actor, resource: Resource, context: AbacContext): { canFreeze: boolean; canRestore: boolean } {
  const frozen = context.subjectState === "FROZEN";
  return {
    canFreeze: !frozen && decide(actor, "freeze", resource, context).allow,
    canRestore: frozen && decide(actor, "restore", resource, context).allow,
  };
}

export type AuthorityCaseView = {
  id: string;
  type: string;
  status: string;
  requiredApprovals: number;
  approvalCount: number;
  createdAt: string;
};

export type ExecutorConsoleView = {
  subjectId: string;
  frozen: boolean;
  canFreeze: boolean;
  canRestore: boolean;
  lifecycleState: string;
  cases: AuthorityCaseView[];
  disputes: AuthorityCaseView[];
  grants: GrantView[];
};

type ReviewerDecision = { reviewer_id: string; decision: string };

function approvalCount(decisions: unknown): number {
  if (!Array.isArray(decisions)) return 0;
  return new Set((decisions as ReviewerDecision[]).filter((d) => d.decision === "APPROVE").map((d) => d.reviewer_id)).size;
}

/**
 * Read-only executor console data for stewards: case status, grants, disputes and freeze state. The reason text
 * of a dispute is not returned. Nothing here activates, expands consent or changes a grant.
 */
export async function loadExecutorConsole(actor: ServiceActor, subjectId: string): Promise<ExecutorConsoleView> {
  return runRead(actor, async ({ tx }) => {
    const bundle = await buildAbacBundle(tx, actor.accountId, subjectId);
    if (!bundle) throw new ServiceError("not_found", "subject_not_found");
    if (!isStewardRole(bundle.actor.roles)) throw new ServiceError("forbidden", "role_insufficient");
    await requireAbac(tx, actor.accountId, subjectId, "read_case", {
      action: "executor.console.read",
      targetType: "subject",
      targetId: subjectId,
      traceId: actor.traceId,
    });

    const subject = await tx.selectFrom("subjects").select("lifecycle_state").where("id", "=", subjectId).executeTakeFirstOrThrow();
    const now = new Date();

    const caseRows = await tx
      .selectFrom("authority_cases")
      .select(["id", "type", "status", "required_approvals", "reviewer_decisions", "created_at"])
      .where("subject_id", "=", subjectId)
      .orderBy("created_at", "desc")
      .limit(50)
      .execute();
    const toCase = (r: (typeof caseRows)[number]): AuthorityCaseView => ({
      id: r.id,
      type: r.type,
      status: r.status,
      requiredApprovals: Number(r.required_approvals),
      approvalCount: approvalCount(r.reviewer_decisions),
      createdAt: new Date(r.created_at).toISOString(),
    });

    const grantRows = await tx
      .selectFrom("grants")
      .select(["action", "grantee_account_id", "audience_id", "valid_from", "expires_at", "revoked_at"])
      .where("subject_id", "=", subjectId)
      .orderBy("valid_from", "desc")
      .limit(100)
      .execute();

    return {
      subjectId,
      frozen: subject.lifecycle_state === "FROZEN",
      ...lifecycleControls(bundle.actor, bundle.resource, bundle.context),
      lifecycleState: subject.lifecycle_state,
      cases: caseRows.filter((r) => r.type !== "DISPUTE").map(toCase),
      disputes: caseRows.filter((r) => r.type === "DISPUTE").map(toCase),
      grants: grantRows.map((r) =>
        toGrantView(
          {
            action: r.action,
            granteeAccountId: r.grantee_account_id,
            audienceId: r.audience_id,
            validFrom: new Date(r.valid_from).toISOString(),
            expiresAt: r.expires_at ? new Date(r.expires_at).toISOString() : null,
            revokedAt: r.revoked_at ? new Date(r.revoked_at).toISOString() : null,
          },
          now,
        ),
      ),
    };
  });
}
