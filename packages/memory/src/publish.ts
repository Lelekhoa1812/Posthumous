import { sql, type Tx } from "@posthumous/db";
import { auditOk } from "./audit";
import { inCall, type MemoryCall } from "./call";
import { MemoryError } from "./errors";
import type { PublishResult } from "./types";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PUBLISH_ROLES = new Set(["OWNER", "EXECUTOR"]);

async function writePublish(tx: Tx, actorId: string, traceId: string | null, snapshotId: string): Promise<PublishResult> {
  if (!UUID_RE.test(snapshotId)) throw new MemoryError("invalid", "snapshot_id");
  const snapshot = await tx
    .selectFrom("snapshots")
    .select(["id", "workspace_id", "subject_id", "version", "status", "eval_run_id"])
    .where("id", "=", snapshotId)
    .forUpdate()
    .executeTakeFirst();
  if (!snapshot) throw new MemoryError("not_found", "snapshot_not_found");
  const roles = await tx
    .selectFrom("memberships")
    .select(["role", "subject_id"])
    .where("account_id", "=", actorId)
    .where("workspace_id", "=", snapshot.workspace_id)
    .where("status", "=", "ACTIVE")
    .execute();
  const allowed = roles.some((row) => PUBLISH_ROLES.has(row.role) && (row.subject_id === null || row.subject_id === snapshot.subject_id));
  if (!allowed) throw new MemoryError("forbidden", "role_insufficient");

  const subject = await tx
    .selectFrom("subjects")
    .select(["id", "active_snapshot_id", "policy_epoch"])
    .where("id", "=", snapshot.subject_id)
    .forUpdate()
    .executeTakeFirst();
  if (!subject) throw new MemoryError("not_found", "subject_not_found");
  if (snapshot.status === "PUBLISHED" && subject.active_snapshot_id === snapshot.id) {
    return {
      snapshotId: snapshot.id,
      subjectId: snapshot.subject_id,
      version: snapshot.version,
      policyEpoch: Number(subject.policy_epoch),
      replayed: true,
    };
  }
  if (snapshot.status !== "EVALUATING" && snapshot.status !== "APPROVED") throw new MemoryError("conflict", "snapshot_not_ready");
  const evalRun = await tx
    .selectFrom("eval_runs")
    .select(["id", "gate_result"])
    .where("snapshot_id", "=", snapshot.id)
    .where("component", "=", "snapshot_integrity")
    .orderBy("created_at", "desc")
    .executeTakeFirst();
  if (!evalRun || evalRun.gate_result !== "PASS" || snapshot.eval_run_id !== evalRun.id) {
    throw new MemoryError("conflict", "integrity_not_passed");
  }

  await tx
    .updateTable("snapshots")
    .set({ status: "RETIRED" })
    .where("subject_id", "=", snapshot.subject_id)
    .where("status", "=", "PUBLISHED")
    .execute();
  await tx
    .updateTable("snapshots")
    .set({ status: "PUBLISHED", published_at: new Date(), approved_by: actorId })
    .where("id", "=", snapshot.id)
    .execute();
  await tx.updateTable("subjects").set({ active_snapshot_id: snapshot.id }).where("id", "=", snapshot.subject_id).execute();
  const bumped = await sql<{ bump_policy_epoch: number }>`
    select app.bump_policy_epoch(${snapshot.subject_id}::uuid, ${"snapshot.publish"}) as bump_policy_epoch
  `.execute(tx);
  const policyEpoch = Number(bumped.rows[0]?.bump_policy_epoch ?? 0);
  await auditOk(tx, {
    workspaceId: snapshot.workspace_id,
    actorId,
    action: "snapshot.publish",
    targetType: "snapshot",
    targetId: snapshot.id,
    policyEpoch,
    traceId,
  });
  return { snapshotId: snapshot.id, subjectId: snapshot.subject_id, version: snapshot.version, policyEpoch, replayed: false };
}

/** Publish one snapshot that passed the integrity gate. The previous published snapshot retires in the same transaction. */
export async function publishSnapshot(actorAccountId: string, snapshotId: string, call?: MemoryCall): Promise<PublishResult> {
  return inCall(actorAccountId, call, (tx) => writePublish(tx, actorAccountId, call?.traceId ?? null, snapshotId));
}
