import { randomUUID } from "node:crypto";
import { sql, withActor, type Tx } from "@posthumous/db";
import type { z } from "zod";
import { auditAfterFailure, insertAuditDeny } from "./audit";
import { hashRequest } from "./hash";
import { beginIdempotent, completeIdempotent } from "./idempotency";
import { mapPgError } from "./pg-errors";
import { ServiceError } from "./errors";
import type { ServiceActor, ServiceOpts } from "./types";

export type MutationMeta = {
  route: string;
  auditAction: string;
  targetType: string;
  workspaceId?: string | null;
  targetId?: string | null;
  skipSuccessAudit?: boolean;
  privilegedStepUp?: boolean;
};

export async function runRead<T>(actor: ServiceActor, fn: (ctx: { requestId: string; tx: Tx }) => Promise<T>): Promise<T> {
  const requestId = randomUUID();
  try {
    return await withActor(actor, async (tx) => fn({ requestId, tx }));
  } catch (err) {
    if (err instanceof ServiceError) throw err;
    throw mapPgError(err);
  }
}

export type MutationAuditHandle = {
  setWorkspaceId: (workspaceId: string | null) => void;
  setPolicyEpoch: (policyEpoch: number | null) => void;
};

export async function runMutation<TInput, TResponse extends Record<string, unknown>>(
  actor: ServiceActor,
  input: TInput,
  schema: z.ZodType<TInput>,
  opts: ServiceOpts | undefined,
  meta: MutationMeta,
  options: {
    /** Reads the grant inside this transaction. A caller-supplied timestamp is never trusted. */
    requireStepUp?: (tx: Tx, accountId: string, sessionFingerprint?: string | null) => Promise<void>;
    /** Resolves workspaceId inside the transaction before precheck so OK and DENY audits land in the workspace hash chain. */
    resolveWorkspaceId?: (tx: Tx, validated: TInput) => Promise<string | null>;
    precheck?: (tx: import("@posthumous/db").Tx, audit: MutationAuditHandle) => Promise<void>;
    body: (tx: import("@posthumous/db").Tx, requestId: string, validated: TInput, audit: MutationAuditHandle) => Promise<TResponse>;
    idempotencyResponse?: (response: TResponse) => Record<string, unknown>;
    httpStatus?: number;
  },
): Promise<TResponse> {
  const validated = schema.parse(input);
  const requestId = randomUUID();
  const requestHash = hashRequest(validated);
  const route = meta.route;
  let resolvedWorkspaceId: string | null = meta.workspaceId ?? null;
  let resolvedPolicyEpoch: number | null = null;
  const auditHandle: MutationAuditHandle = {
    setWorkspaceId: (ws) => {
      if (ws) resolvedWorkspaceId = ws;
    },
    setPolicyEpoch: (epoch) => {
      if (epoch !== null && Number.isFinite(epoch)) resolvedPolicyEpoch = epoch;
    },
  };

  try {
    return await withActor(actor, async (tx) => {
      // Step-up is checked before an idempotent replay, so a stale session cannot reuse a stored response.
      if (meta.privilegedStepUp && options.requireStepUp) {
        await options.requireStepUp(tx, actor.accountId, actor.sessionFingerprint);
      }

      const { replay, first } = await beginIdempotent(
        tx,
        actor.accountId,
        route,
        opts?.idempotencyKey,
        requestHash,
        (row) => (row && typeof row === "object" ? (row as TResponse) : null),
      );
      if (replay) return { ...replay, requestId: replay.requestId ?? requestId } as TResponse;

      if (!resolvedWorkspaceId && options.resolveWorkspaceId) {
        resolvedWorkspaceId = await options.resolveWorkspaceId(tx, validated);
      }

      if (options.precheck) await options.precheck(tx, auditHandle);

      const response = await options.body(tx, requestId, validated, auditHandle);

      if (!meta.skipSuccessAudit) {
        const ws = resolvedWorkspaceId ?? (response.workspaceId as string | undefined) ?? null;
        const target = (meta.targetId ?? (response.id as string | undefined) ?? null) as string | null;
        const epoch = resolvedPolicyEpoch ?? (response as { policyEpoch?: number }).policyEpoch ?? null;
        await sql`
          insert into audit_events (workspace_id, actor_id, action, target_type, target_id, result, policy_epoch, trace_id)
          values (${ws}, ${actor.accountId}, ${meta.auditAction}, ${meta.targetType}, ${target}, ${"OK"}, ${epoch}, ${actor.traceId ?? null})
        `.execute(tx);
      }

      const stored = options.idempotencyResponse ? options.idempotencyResponse(response) : response;
      if (first && opts?.idempotencyKey) {
        await completeIdempotent(tx, actor.accountId, route, opts.idempotencyKey, options.httpStatus ?? 200, stored);
      }

      return response;
    });
  } catch (err) {
    if (err instanceof ServiceError) {
      if (err.code === "step_up_required") throw err;
      if (err.code === "forbidden" || err.code === "invalid" || err.code === "conflict") {
        await auditAfterFailure(actor, {
          workspaceId: resolvedWorkspaceId,
          action: meta.auditAction,
          targetType: meta.targetType,
          targetId: meta.targetId ?? null,
          reasonCode: err.message,
          traceId: actor.traceId,
          result: err.code === "invalid" ? "ERROR" : "DENY",
        }).catch(() => undefined);
      }
      throw err;
    }
    const mapped = mapPgError(err);
    await auditAfterFailure(actor, {
      workspaceId: resolvedWorkspaceId,
      action: meta.auditAction,
      targetType: meta.targetType,
      targetId: meta.targetId ?? null,
      reasonCode: mapped.message,
      traceId: actor.traceId,
      result: mapped.code === "invalid" ? "ERROR" : "DENY",
    }).catch(() => undefined);
    throw mapped;
  }
}

export async function denyWithAudit(
  actor: ServiceActor,
  row: {
    workspaceId: string | null;
    action: string;
    targetType: string;
    targetId: string | null;
    reasonCode: string;
    traceId?: string;
  },
): Promise<never> {
  await withActor(actor, (tx) => insertAuditDeny(tx, actor.accountId, row));
  throw new ServiceError("forbidden", row.reasonCode);
}