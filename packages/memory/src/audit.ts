import { sql, type Tx } from "@posthumous/db";

export async function auditOk(
  tx: Tx,
  row: {
    workspaceId: string;
    actorId: string;
    action: string;
    targetType: string;
    targetId: string;
    policyEpoch: number | null;
    traceId?: string | null;
  },
): Promise<void> {
  await sql`
    insert into audit_events (workspace_id, actor_id, action, target_type, target_id, result, policy_epoch, trace_id)
    values (${row.workspaceId}, ${row.actorId}, ${row.action}, ${row.targetType}, ${row.targetId}, ${"OK"}, ${row.policyEpoch}, ${row.traceId ?? null})
  `.execute(tx);
}
