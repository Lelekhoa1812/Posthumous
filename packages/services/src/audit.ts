import { sql, withActor, type Tx } from "@posthumous/db";
import type { ServiceActor } from "./types.js";

export async function insertAuditOk(
  tx: Tx,
  actorId: string,
  row: {
    workspaceId: string | null;
    action: string;
    targetType: string;
    targetId: string | null;
    policyEpoch?: number | null;
    traceId?: string;
  },
): Promise<void> {
  await sql`
    insert into audit_events (workspace_id, actor_id, action, target_type, target_id, result, policy_epoch, trace_id)
    values (${row.workspaceId}, ${actorId}, ${row.action}, ${row.targetType}, ${row.targetId}, ${"OK"}, ${row.policyEpoch ?? null}, ${row.traceId ?? null})
  `.execute(tx);
}

export async function insertAuditDeny(
  tx: Tx,
  actorId: string,
  row: {
    workspaceId: string | null;
    action: string;
    targetType: string;
    targetId: string | null;
    reasonCode: string;
    policyEpoch?: number | null;
    traceId?: string;
    result?: "DENY" | "ERROR";
  },
): Promise<void> {
  await sql`
    insert into audit_events (workspace_id, actor_id, action, target_type, target_id, result, reason_code, policy_epoch, trace_id)
  values (${row.workspaceId}, ${actorId}, ${row.action}, ${row.targetType}, ${row.targetId}, ${row.result ?? "DENY"}, ${row.reasonCode}, ${row.policyEpoch ?? null}, ${row.traceId ?? null})
  `.execute(tx);
}

export async function auditAfterFailure(
  actor: ServiceActor,
  row: Parameters<typeof insertAuditDeny>[2],
): Promise<void> {
  await withActor(actor, (tx) => insertAuditDeny(tx, actor.accountId, row));
}