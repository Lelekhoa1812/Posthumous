import { UuidSchema, type ReplicaState, type SubjectLifecycleState } from "@posthumous/contracts";
import { isTransitionOk, transition } from "@posthumous/core";
import { hasErasureTaskDeletedCount, sql, withJob, type Tx } from "@posthumous/db";
import { withStorageScopePrefix } from "@posthumous/store-scope";
import { deleteObjectWithReceipt, listObjects } from "@posthumous/storage";
import { createCloner, parseVoiceRef, replicaLabelPrefix } from "@posthumous/voice";
import { z } from "zod";
import { requireAbac } from "./abac-context";
import { ServiceError } from "./errors";
import { runMutation, runRead } from "./execute";
import { assertStepUpFresh } from "./step-up";
import type { ServiceActor, ServiceOpts } from "./types";
import { jobVoiceDeps, moveReplica } from "./voice";

/** withJob requires a workspace UUID; initial request claiming discovers workspace_id and subject_id. */
const MAINTENANCE_WORKSPACE_ID = "00000000-0000-0000-0000-000000000000";

/** Canonical execution order of the durable subject-erasure DAG. */
export const ERASURE_TASK_ORDER = [
  "voice_replicas",
  "storage_objects",
  "postgres_records",
  "deletion_ledger",
] as const;

export type ErasureTaskStage = (typeof ERASURE_TASK_ORDER)[number];

const UPSTREAM_STAGES: readonly ErasureTaskStage[] = [
  "voice_replicas",
  "storage_objects",
  "postgres_records",
];

export const RequestSubjectErasureSchema = z.strictObject({
  subjectId: UuidSchema,
  reason: z.string().trim().min(1).max(200).optional(),
});

export type RequestSubjectErasureInput = z.infer<typeof RequestSubjectErasureSchema>;

export type RequestSubjectErasureResult = {
  erasureRequestId: string;
  subjectId: string;
  state: "PENDING";
  policyEpoch: number;
  requestId: string;
};

export type ErasureTaskView = {
  id: string;
  stage: string;
  state: string;
  attempts: number;
  updatedAt: string;
};

export type ErasureRequestView = {
  id: string;
  subjectId: string;
  scope: string;
  state: string;
  createdAt: string;
  completedAt: string | null;
  tasks: ErasureTaskView[];
};

export type ErasureDagResult =
  | { status: "SKIPPED"; erasureRequestId: string }
  | {
      status: "COMPLETED";
      erasureRequestId: string;
      subjectId: string;
      deletedObjects: number;
      deletedReplicas: number;
      policyEpoch: number;
    }
  | {
      status: "FAILED";
      erasureRequestId: string;
      subjectId: string;
      failedStage: ErasureTaskStage;
      errorCode: string;
      deletedObjects: number;
      deletedReplicas: number;
    };

export type ErasureJobScope = { workspaceId: string; subjectId: string };

/** Named mock/adapter signature for removing one voice replica at the external provider. */
export type ErasureVoiceRemover = (input: {
  workspaceId: string;
  subjectId: string;
  replicaId: string;
  providerId: string;
  opaqueProviderRef: string | null;
}) => Promise<void>;

/** Named mock/adapter signature for deleting one object from S3-compatible storage. */
/** Resolves with a receipt. `existed: false` means the object was already gone and must not count as deleted. */
export type ErasureStorageDeleter = (input: { key: string; bucket?: string }) => Promise<unknown>;

/** Storage deletes are counted only when the receipt says the object existed. Mocks that omit the flag count as deleted. */
function receiptExisted(receipt: unknown): boolean {
  const r = receipt as { existed?: unknown } | null | undefined;
  return r?.existed !== false;
}

/** Keep a long storage stage alive for the stale-RUNNING reclaim (0046 reclaims after 20 minutes without progress). */
export const ERASURE_HEARTBEAT_MS = 60_000;

/** Named mock/adapter signature for listing objects under a subject-scoped storage prefix. */
export type ErasureStorageLister = (input: { prefix: string; bucket?: string }) => Promise<Array<{ key: string }>>;

/** Named mock/adapter interface over the worker-scoped database steps of the erasure DAG. */
export type ErasureDagDb = {
  claimRequest: (requestId: string) => Promise<{ workspaceId: string; subjectId: string; scope: string } | null>;
  listTasks: (
    scope: ErasureJobScope,
    requestId: string,
  ) => Promise<Array<{ id: string; targetType: string; state: string; deletedCount?: number }>>;
  listReplicas: (
    scope: ErasureJobScope,
  ) => Promise<Array<{ id: string; state: string; providerId: string; opaqueProviderRef: string | null }>>;
  markReplicaDeleting: (scope: ErasureJobScope, replicaId: string, fromState: string) => Promise<void>;
  markReplicaDeleted: (scope: ErasureJobScope, replicaId: string) => Promise<void>;
  listStorageRefs: (scope: ErasureJobScope) => Promise<Array<{ key: string; bucket?: string }>>;
  purgePostgresRecords: (scope: ErasureJobScope) => Promise<void>;
  completeTask: (
    scope: ErasureJobScope,
    taskId: string,
    status: "COMPLETED" | "FAILED",
    errorCode?: string | null,
    deletedCount?: number,
  ) => Promise<void>;
  finaliseRequest: (
    scope: ErasureJobScope,
    input: { requestId: string; subjectId: string; deletedObjects: number; deletedReplicas: number },
  ) => Promise<{ policyEpoch: number }>;
  /** Refreshes the request's progress timestamp so a live worker is never reclaimed as stale. Optional for mocks. */
  touchRequest?: (scope: ErasureJobScope, requestId: string) => Promise<void>;
};

export type ErasureTestRuntime = {
  /** Named mock voice remover. Rejected outside Vitest or in production (Invariant 8). */
  removeVoiceReplica?: ErasureVoiceRemover;
  /** Named mock storage object deleter. Rejected outside Vitest or in production (Invariant 8). */
  deleteStorageObject?: ErasureStorageDeleter;
  /** Named mock storage prefix lister. Rejected outside Vitest or in production (Invariant 8). */
  listStorageObjects?: ErasureStorageLister;
  /** Named mock database driver for unit testing DAG orchestration. Rejected outside Vitest or in production. */
  db?: ErasureDagDb;
};

let configuredTestRuntime: ErasureTestRuntime = {};

function isTestEnv(): boolean {
  return Boolean(process.env.VITEST) && process.env.NODE_ENV !== "production";
}

function hasOverrides(rt: ErasureTestRuntime | undefined): boolean {
  if (!rt) return false;
  return Boolean(rt.removeVoiceReplica || rt.deleteStorageObject || rt.listStorageObjects || rt.db);
}

function assertTestRuntimeAllowed(rt: ErasureTestRuntime | undefined): void {
  if ((hasOverrides(rt) || hasOverrides(configuredTestRuntime)) && !isTestEnv()) {
    throw new Error("mock adapters are rejected in production");
  }
}

/**
 * Injects named test doubles for erasure DAG verification.
 * Guarded by `process.env.VITEST && process.env.NODE_ENV !== "production"` so production code rejects mock adapters (Invariant 8).
 */
export function configureErasureRuntimeForTests(next: ErasureTestRuntime | null): void {
  if (!isTestEnv()) {
    throw new Error("mock adapters are rejected outside tests");
  }
  configuredTestRuntime = next ?? {};
}

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function stageRank(targetType: string): number {
  const idx = ERASURE_TASK_ORDER.indexOf(targetType as ErasureTaskStage);
  return idx === -1 ? ERASURE_TASK_ORDER.length : idx;
}

/**
 * Requests permanent erasure of a subject (Wave 4D / B08).
 *
 * Enforces a fresh email step-up grant (`assertStepUpFresh`) and ABAC `"erase"` authorisation inside the request
 * transaction, moves the subject to `DELETION_PENDING` (bumping `policy_epoch` and suspending active sessions),
 * and queues a `PENDING` erasure request with ordered DAG tasks (`voice_replicas`, `storage_objects`,
 * `postgres_records`, `deletion_ledger`).
 */
export async function requestSubjectErasure(
  actor: ServiceActor,
  input: RequestSubjectErasureInput,
  opts?: ServiceOpts,
): Promise<RequestSubjectErasureResult> {
  const validatedInput = RequestSubjectErasureSchema.parse(input);

  const response = await runMutation(
    actor,
    validatedInput,
    RequestSubjectErasureSchema,
    opts,
    {
      route: "erasure.request",
      auditAction: "erasure.requested",
      targetType: "subject",
      targetId: validatedInput.subjectId,
      privilegedStepUp: true,
    },
    {
      requireStepUp: assertStepUpFresh,
      precheck: async (tx) => {
        await requireAbac(tx, actor.accountId, validatedInput.subjectId, "erase", {
          action: "erasure.requested",
          targetType: "subject",
          targetId: validatedInput.subjectId,
          traceId: actor.traceId,
        });
      },
      body: async (tx, requestId, validated) => {
        const current = await tx
          .selectFrom("subjects")
          .select(["workspace_id", "lifecycle_state", "frozen_from_state", "deceased_attested_at", "policy_epoch"])
          .where("id", "=", validated.subjectId)
          .forUpdate()
          .executeTakeFirst();
        if (!current) throw new ServiceError("not_found", "subject_not_found");
        if (current.lifecycle_state === "DELETED") throw new ServiceError("conflict", "subject_already_deleted");

        const existing = await tx
          .selectFrom("erasure_requests")
          .select("id")
          .where("subject_id", "=", validated.subjectId)
          .where("state", "in", ["PENDING", "RUNNING"])
          .executeTakeFirst();
        if (existing) throw new ServiceError("conflict", "erasure_in_progress");

        let policyEpoch: number;
        if (current.lifecycle_state === "DELETION_PENDING") {
          const bumped = await sql<{ epoch: number | string }>`
            select app.bump_policy_epoch(${validated.subjectId}::uuid, ${"erasure.requested"}) as epoch
          `.execute(tx);
          policyEpoch = Number(bumped.rows[0]?.epoch ?? current.policy_epoch);
        } else {
          const next = transition("subject", current.lifecycle_state, "request_deletion", {
            frozenFromState: current.frozen_from_state ?? undefined,
            deathAttested: current.deceased_attested_at != null,
          });
          if (!isTransitionOk(next)) throw new ServiceError("conflict", next.reason);
          // subjects_guard bumps policy_epoch and suspends all active sessions in this transaction.
          const updated = await tx
            .updateTable("subjects")
            .set({ lifecycle_state: next.to as SubjectLifecycleState })
            .where("id", "=", validated.subjectId)
            .returning("policy_epoch")
            .executeTakeFirstOrThrow();
          policyEpoch = Number(updated.policy_epoch);
        }

        const insertedReq = await tx
          .insertInto("erasure_requests")
          .values({
            workspace_id: current.workspace_id,
            subject_id: validated.subjectId,
            requester_id: actor.accountId,
            scope: "SUBJECT",
            target_id: validated.subjectId,
            state: "PENDING",
            reason: validated.reason ?? null,
          })
          .returning("id")
          .executeTakeFirstOrThrow();

        for (const stage of ERASURE_TASK_ORDER) {
          await tx
            .insertInto("erasure_tasks")
            .values({
              workspace_id: current.workspace_id,
              erasure_request_id: insertedReq.id,
              subject_id: validated.subjectId,
              target_type: stage,
              target_id: validated.subjectId,
              state: "PENDING",
            })
            .execute();
        }

        return {
          erasureRequestId: insertedReq.id,
          subjectId: validated.subjectId,
          state: "PENDING" as const,
          policyEpoch,
          requestId,
          workspaceId: current.workspace_id,
        };
      },
      idempotencyResponse: (r) => ({
        erasureRequestId: r.erasureRequestId,
        subjectId: r.subjectId,
        state: r.state,
        policyEpoch: r.policyEpoch,
        requestId: r.requestId,
      }),
      httpStatus: 202,
    },
  );

  return {
    erasureRequestId: response.erasureRequestId,
    subjectId: response.subjectId,
    state: response.state,
    policyEpoch: response.policyEpoch,
    requestId: response.requestId,
  };
}

/**
 * Lists recent erasure requests and task statuses for a subject.
 * Re-checks ABAC `"read_deletion_status"` so stewards can inspect progress even in `DELETION_PENDING` or `DELETED`.
 */
export async function listSubjectErasures(actor: ServiceActor, subjectId: string, limit = 20): Promise<ErasureRequestView[]> {
  UuidSchema.parse(subjectId);
  return runRead(actor, async ({ tx }) => {
    await requireAbac(tx, actor.accountId, subjectId, "read_deletion_status", {
      action: "erasure.read",
      targetType: "subject",
      targetId: subjectId,
      traceId: actor.traceId,
    });

    const requests = await tx
      .selectFrom("erasure_requests")
      .select(["id", "subject_id", "scope", "state", "created_at", "completed_at"])
      .where("subject_id", "=", subjectId)
      .orderBy("created_at", "desc")
      .limit(Math.min(Math.max(limit, 1), 100))
      .execute();

    if (requests.length === 0) return [];

    const requestIds = requests.map((r) => r.id);
    const taskRows = await tx
      .selectFrom("erasure_tasks")
      .select(["id", "erasure_request_id", "target_type", "state", "attempts", "updated_at"])
      .where("subject_id", "=", subjectId)
      .where("erasure_request_id", "in", requestIds)
      .execute();

    const byRequest = new Map<string, ErasureTaskView[]>();
    for (const task of taskRows) {
      const list = byRequest.get(task.erasure_request_id) ?? [];
      list.push({
        id: task.id,
        stage: task.target_type,
        state: task.state,
        attempts: task.attempts,
        updatedAt: iso(task.updated_at),
      });
      byRequest.set(task.erasure_request_id, list);
    }

    return requests.map((req) => ({
      id: req.id,
      subjectId: req.subject_id,
      scope: req.scope,
      state: req.state,
      createdAt: iso(req.created_at),
      completedAt: req.completed_at ? iso(req.completed_at) : null,
      tasks: (byRequest.get(req.id) ?? []).sort((a, b) => stageRank(a.stage) - stageRank(b.stage)),
    }));
  });
}

/** Default production voice-replica remover calling the external provider outside any DB transaction. */
async function removeVoiceReplicaAtProvider(input: {
  workspaceId: string;
  subjectId: string;
  replicaId: string;
  providerId: string;
  opaqueProviderRef: string | null;
}): Promise<void> {
  const cloner = createCloner(jobVoiceDeps(input.workspaceId));
  const ref = input.opaqueProviderRef ? parseVoiceRef(input.opaqueProviderRef) : null;
  if (ref) {
    await cloner.remove(ref);
    return;
  }
  if (input.providerId === "fish_audio") {
    await cloner.sweep(replicaLabelPrefix(input.replicaId));
  }
}

/** Moves a voice replica through valid replica lifecycle transitions to DELETING inside a worker transaction. */
async function moveReplicaToDeleting(tx: Tx, replicaId: string, fromState: string): Promise<void> {
  let state = fromState as ReplicaState;
  if (state === "DELETING" || state === "DELETED") return;
  if (state === "ACTIVE") {
    const suspended = await moveReplica(tx, replicaId, "ACTIVE", "suspend", {});
    state = suspended.state as ReplicaState;
  } else if (state === "PROVISIONING" || state === "VALIDATING") {
    const failed = await moveReplica(tx, replicaId, state, "fail", {}, { failure_code: "erasure_requested" });
    state = failed.state as ReplicaState;
  }
  await moveReplica(tx, replicaId, state, "begin_deletion", {});
}

/** Production worker-scoped database driver (uses `withJob` exclusively — never `withOwner`, Invariant 1). */
const realErasureDagDb: ErasureDagDb = {
  async claimRequest(requestId) {
    return withJob({ workspaceId: MAINTENANCE_WORKSPACE_ID }, async (tx) => {
      const result = await sql<{ workspace_id: string; subject_id: string; scope: string }>`
        select workspace_id, subject_id, scope from app.claim_erasure_request(${requestId}::uuid)
      `.execute(tx);
      const row = result.rows[0];
      if (!row) return null;
      return { workspaceId: row.workspace_id, subjectId: row.subject_id, scope: row.scope };
    });
  },

  async listTasks(scope, requestId) {
    return withJob(scope, async (tx) => {
      const hasCounts = await hasErasureTaskDeletedCount(tx);
      if (hasCounts) {
        const rows = await tx
          .selectFrom("erasure_tasks")
          .select(["id", "target_type", "state", "deleted_count"])
          .where("erasure_request_id", "=", requestId)
          .where("subject_id", "=", scope.subjectId)
          .execute();
        return rows.map((row) => ({
          id: row.id,
          targetType: row.target_type,
          state: row.state,
          deletedCount: Number(row.deleted_count ?? 0),
        }));
      }
      const rows = await tx
        .selectFrom("erasure_tasks")
        .select(["id", "target_type", "state"])
        .where("erasure_request_id", "=", requestId)
        .where("subject_id", "=", scope.subjectId)
        .execute();
      return rows.map((row) => ({ id: row.id, targetType: row.target_type, state: row.state, deletedCount: 0 }));
    });
  },

  async listReplicas(scope) {
    return withJob(scope, async (tx) => {
      const rows = await tx
        .selectFrom("replicas")
        .select(["id", "state", "provider_id", "opaque_provider_ref"])
        .where("workspace_id", "=", scope.workspaceId)
        .where("subject_id", "=", scope.subjectId)
        .where("state", "<>", "DELETED")
        .execute();
      return rows.map((row) => ({
        id: row.id,
        state: row.state,
        providerId: row.provider_id,
        opaqueProviderRef: row.opaque_provider_ref,
      }));
    });
  },

  async markReplicaDeleting(scope, replicaId, fromState) {
    await withJob(scope, (tx) => moveReplicaToDeleting(tx, replicaId, fromState));
  },

  async markReplicaDeleted(scope, replicaId) {
    await withJob(scope, async (tx) => {
      const current = await tx
        .selectFrom("replicas")
        .select("state")
        .where("id", "=", replicaId)
        .forUpdate()
        .executeTakeFirst();
      if (!current || current.state !== "DELETING") return;
      await moveReplica(tx, replicaId, "DELETING", "purged", { erasureVerified: true }, { opaque_provider_ref: null });
    });
  },

  async listStorageRefs(scope) {
    return withJob(scope, async (tx) => {
      const out: Array<{ key: string; bucket?: string }> = [];

      const blobs = await sql<{ bucket: string; object_key: string }>`
        select distinct b.bucket, b.object_key
        from blobs b
        where b.workspace_id = ${scope.workspaceId}::uuid
          and b.state <> 'PURGED'
          and (
            b.id in (select original_blob_id from assets where subject_id = ${scope.subjectId}::uuid and original_blob_id is not null)
            or b.id in (select blob_id from derivatives where subject_id = ${scope.subjectId}::uuid and blob_id is not null)
            or b.id in (select blob_id from uploads where subject_id = ${scope.subjectId}::uuid and blob_id is not null)
            or b.id in (select restricted_blob_id from biometric_refs where subject_id = ${scope.subjectId}::uuid and restricted_blob_id is not null)
            or b.id in (select manifest_blob_id from snapshots where subject_id = ${scope.subjectId}::uuid and manifest_blob_id is not null)
            or b.id in (select blob_id from exports where subject_id = ${scope.subjectId}::uuid and blob_id is not null)
          )
      `.execute(tx);
      for (const row of blobs.rows) out.push({ key: row.object_key, bucket: row.bucket });

      const samples = await tx
        .selectFrom("voice_samples")
        .select("object_key")
        .where("workspace_id", "=", scope.workspaceId)
        .where("subject_id", "=", scope.subjectId)
        .execute();
      for (const row of samples) out.push({ key: row.object_key });

      const exportsRows = await tx
        .selectFrom("exports")
        .select(["bucket", "object_key"])
        .where("workspace_id", "=", scope.workspaceId)
        .where("subject_id", "=", scope.subjectId)
        .where("object_key", "is not", null)
        .execute();
      for (const row of exportsRows) {
        if (row.object_key) out.push({ key: row.object_key, ...(row.bucket ? { bucket: row.bucket } : {}) });
      }

      return out;
    });
  },

  async purgePostgresRecords(scope) {
    await withJob(scope, async (tx) => {
      await sql`select app.purge_subject_records(${scope.subjectId}::uuid)`.execute(tx);
    });
  },

  async completeTask(scope, taskId, status, errorCode = null, deletedCount = 0) {
    await withJob(scope, async (tx) => {
      const hasCounts = await hasErasureTaskDeletedCount(tx);
      if (hasCounts) {
        await sql`
          select app.complete_erasure_task(${taskId}::uuid, ${status}::text, ${errorCode}::text, ${deletedCount}::int)
        `.execute(tx);
        return;
      }
      await sql`select app.complete_erasure_task(${taskId}::uuid, ${status}::text, ${errorCode}::text)`.execute(tx);
    });
  },

  async touchRequest(scope, requestId) {
    await withJob(scope, async (tx) => {
      await sql`select app.touch_erasure_request(${requestId}::uuid)`.execute(tx);
    });
  },

  async finaliseRequest(scope, input) {
    return withJob(scope, async (tx) => {
      const result = await sql<{ epoch: number | string }>`
        select app.finalise_erasure_request(
          ${input.requestId}::uuid,
          ${input.subjectId}::uuid,
          ${input.deletedObjects}::int,
          ${input.deletedReplicas}::int
        ) as epoch
      `.execute(tx);
      return { policyEpoch: Number(result.rows[0]?.epoch ?? 0) };
    });
  },
};

/**
 * Durable worker orchestration for subject erasure (Wave 4D / B08).
 *
 * Runs strictly under `withJob` (never `withOwner`). Executes stages in strict order:
 * `voice_replicas` -> `storage_objects` -> `postgres_records` -> `deletion_ledger`.
 *
 * Fail-closed: if provider voice deletion, storage deletion, or Postgres purge fails, the failing task and request
 * are marked `FAILED` and `app.finalise_erasure_request` is NEVER called, so the subject stays `DELETION_PENDING`.
 */
export async function runErasureDag(requestId: string, runtime?: ErasureTestRuntime): Promise<ErasureDagResult> {
  assertTestRuntimeAllowed(runtime);
  UuidSchema.parse(requestId);

  const effective: ErasureTestRuntime = isTestEnv() ? { ...configuredTestRuntime, ...runtime } : {};
  const db = effective.db ?? realErasureDagDb;
  const removeVoice = effective.removeVoiceReplica ?? removeVoiceReplicaAtProvider;
  const deleteStorage = effective.deleteStorageObject ?? deleteObjectWithReceipt;
  const listStorage = effective.listStorageObjects ?? listObjects;

  const claimed = await db.claimRequest(requestId);
  if (!claimed) return { status: "SKIPPED", erasureRequestId: requestId };

  const scope: ErasureJobScope = { workspaceId: claimed.workspaceId, subjectId: claimed.subjectId };
  const rawTasks = await db.listTasks(scope, requestId);
  const taskByStage = new Map<string, { id: string; targetType: string; state: string; deletedCount?: number }>();
  for (const task of rawTasks) taskByStage.set(task.targetType, task);

  const voiceTask = taskByStage.get("voice_replicas");
  const storageTask = taskByStage.get("storage_objects");
  const priorVoiceDeleted = Math.max(0, Number(voiceTask?.deletedCount ?? 0));
  const priorStorageDeleted = Math.max(0, Number(storageTask?.deletedCount ?? 0));

  let deletedReplicas = priorVoiceDeleted;
  let deletedObjects = priorStorageDeleted;
  const completedStages = new Set<ErasureTaskStage>();

  // Stage 1: delete external provider voice replicas before touching storage or database rows.
  if (voiceTask && voiceTask.state !== "COMPLETED") {
    let stageDeletedReplicas = 0;
    try {
      const replicas = await db.listReplicas(scope);
      for (const replica of replicas) {
        await db.markReplicaDeleting(scope, replica.id, replica.state);
        await removeVoice({
          workspaceId: scope.workspaceId,
          subjectId: scope.subjectId,
          replicaId: replica.id,
          providerId: replica.providerId,
          opaqueProviderRef: replica.opaqueProviderRef,
        });
        await db.markReplicaDeleted(scope, replica.id);
        stageDeletedReplicas += 1;
        deletedReplicas = priorVoiceDeleted + stageDeletedReplicas;
      }
      await db.completeTask(scope, voiceTask.id, "COMPLETED", null, stageDeletedReplicas);
      completedStages.add("voice_replicas");
    } catch {
      await db.completeTask(scope, voiceTask.id, "FAILED", "voice_delete_failed", stageDeletedReplicas);
      return {
        status: "FAILED",
        erasureRequestId: requestId,
        subjectId: scope.subjectId,
        failedStage: "voice_replicas",
        errorCode: "voice_delete_failed",
        deletedObjects,
        deletedReplicas,
      };
    }
  } else if (voiceTask?.state === "COMPLETED") {
    completedStages.add("voice_replicas");
  }

  // Stage 2: delete S3 storage objects (referenced blobs, voice samples, exports, and subject-scoped prefixes).
  // Counts are per object that actually existed: a retry never recounts objects an earlier attempt removed.
  if (storageTask && storageTask.state !== "COMPLETED") {
    let stageDeletedObjects = 0;
    try {
      const refs = await db.listStorageRefs(scope);
      const unique = new Map<string, { key: string; bucket?: string }>();
      const seenKeys = new Set<string>();
      for (const ref of refs) {
        unique.set(`${ref.bucket ?? ""}:${ref.key}`, ref);
        seenKeys.add(ref.key);
      }

      const subjectPrefixes = [
        withStorageScopePrefix(`ws/${scope.workspaceId}/voice/${scope.subjectId}/`),
        withStorageScopePrefix(`ws/${scope.workspaceId}/subjects/${scope.subjectId}/`),
      ];
      for (const prefix of subjectPrefixes) {
        const listed = await listStorage({ prefix });
        for (const obj of listed) {
          if (seenKeys.has(obj.key)) continue;
          seenKeys.add(obj.key);
          unique.set(`:${obj.key}`, { key: obj.key });
        }
      }

      let lastProgressAt = Date.now();
      for (const ref of unique.values()) {
        const receipt = await deleteStorage({ key: ref.key, ...(ref.bucket ? { bucket: ref.bucket } : {}) });
        if (receiptExisted(receipt)) stageDeletedObjects += 1;
        if (db.touchRequest && Date.now() - lastProgressAt >= ERASURE_HEARTBEAT_MS) {
          await db.touchRequest(scope, requestId).catch(() => undefined);
          lastProgressAt = Date.now();
        }
      }
      deletedObjects = priorStorageDeleted + stageDeletedObjects;
      await db.completeTask(scope, storageTask.id, "COMPLETED", null, stageDeletedObjects);
      completedStages.add("storage_objects");
    } catch {
      // Record what this attempt removed before failing, so the durable count keeps partial progress.
      await db.completeTask(scope, storageTask.id, "FAILED", "storage_delete_failed", stageDeletedObjects);
      deletedObjects = priorStorageDeleted + stageDeletedObjects;
      return {
        status: "FAILED",
        erasureRequestId: requestId,
        subjectId: scope.subjectId,
        failedStage: "storage_objects",
        errorCode: "storage_delete_failed",
        deletedObjects,
        deletedReplicas,
      };
    }
  } else if (storageTask?.state === "COMPLETED") {
    completedStages.add("storage_objects");
  }

  // Stage 3: purge Postgres subject content rows (preserving append-only compliance records).
  const postgresTask = taskByStage.get("postgres_records");
  if (postgresTask && postgresTask.state !== "COMPLETED") {
    try {
      await db.purgePostgresRecords(scope);
      await db.completeTask(scope, postgresTask.id, "COMPLETED", null);
      completedStages.add("postgres_records");
    } catch {
      await db.completeTask(scope, postgresTask.id, "FAILED", "postgres_purge_failed");
      return {
        status: "FAILED",
        erasureRequestId: requestId,
        subjectId: scope.subjectId,
        failedStage: "postgres_records",
        errorCode: "postgres_purge_failed",
        deletedObjects,
        deletedReplicas,
      };
    }
  } else if (postgresTask?.state === "COMPLETED") {
    completedStages.add("postgres_records");
  }

  // Fail-closed guard: only finalise when every upstream stage is COMPLETED.
  for (const stage of UPSTREAM_STAGES) {
    if (!completedStages.has(stage)) {
      const ledgerTask = taskByStage.get("deletion_ledger");
      if (ledgerTask) {
        await db.completeTask(scope, ledgerTask.id, "FAILED", "upstream_stage_incomplete");
      }
      return {
        status: "FAILED",
        erasureRequestId: requestId,
        subjectId: scope.subjectId,
        failedStage: "deletion_ledger",
        errorCode: "upstream_stage_incomplete",
        deletedObjects,
        deletedReplicas,
      };
    }
  }

  // Stage 4: write immutable non-content deletion_ledger row (counts only), transition DELETION_PENDING -> DELETED, bump policy_epoch.
  try {
    const finalised = await db.finaliseRequest(scope, {
      requestId,
      subjectId: scope.subjectId,
      deletedObjects,
      deletedReplicas,
    });
    return {
      status: "COMPLETED",
      erasureRequestId: requestId,
      subjectId: scope.subjectId,
      deletedObjects,
      deletedReplicas,
      policyEpoch: finalised.policyEpoch,
    };
  } catch {
    const ledgerTask = taskByStage.get("deletion_ledger");
    if (ledgerTask) {
      await db.completeTask(scope, ledgerTask.id, "FAILED", "finalise_failed").catch(() => undefined);
    }
    return {
      status: "FAILED",
      erasureRequestId: requestId,
      subjectId: scope.subjectId,
      failedStage: "deletion_ledger",
      errorCode: "finalise_failed",
      deletedObjects,
      deletedReplicas,
    };
  }
}

export type RetryFailedErasuresOptions = {
  limit?: number;
  maxAttempts?: number;
  cooldownMinutes?: number;
  /** Test-only runtime injection; rejected outside Vitest or in production (Invariant 8). */
  runtime?: ErasureTestRuntime;
};

export type RetryFailedErasuresResult = {
  scanned: number;
  retried: number;
  completed: number;
  failed: number;
};

type RetryableErasureRow = {
  request_id: string;
  state?: string;
  failed_attempts?: number | string | null;
  last_updated_at?: Date | string | null;
};

/** True when Postgres reports that migration 0044's helper function does not yet exist on an older database. */
function isMissingRetryHelperFunction(err: unknown): boolean {
  if (typeof err === "object" && err !== null && "code" in err && String((err as { code?: unknown }).code) === "42883") {
    return true;
  }
  const msg = err instanceof Error ? err.message.toLowerCase() : "";
  return msg.includes("due_retryable_erasure_requests") && msg.includes("does not exist");
}

/**
 * Durable maintenance sweep that retries transiently `FAILED` subject erasure requests (Wave 13C / B08).
 *
 * Uses `withJob` exclusively (never `withOwner`, Invariant 1) to discover `FAILED` `erasure_requests` whose
 * failed task has `attempts < maxAttempts` (default 5) and `updated_at < now() - cooldown` (default 5 min),
 * then invokes `runErasureDag` directly using migration 0042's in-place `FAILED` claim.
 * Degrades gracefully when migration 0044 is not yet applied (PG `42883`).
 */
export async function retryRetryableFailedErasures(
  opts: RetryFailedErasuresOptions = {},
): Promise<RetryFailedErasuresResult> {
  assertTestRuntimeAllowed(opts.runtime);

  const limit = Math.min(Math.max(Math.trunc(opts.limit ?? 10), 1), 100);
  const maxAttempts = Math.min(Math.max(Math.trunc(opts.maxAttempts ?? 5), 1), 100);
  const cooldownMinutes = Math.min(Math.max(Math.trunc(opts.cooldownMinutes ?? 5), 0), 10_080);

  let candidates: RetryableErasureRow[] = [];
  try {
    candidates = await withJob({ workspaceId: MAINTENANCE_WORKSPACE_ID }, async (tx) => {
      const result = await sql<RetryableErasureRow>`
        select request_id, state, failed_attempts, last_updated_at
        from app.due_retryable_erasure_requests(${limit}, ${maxAttempts}, ${cooldownMinutes})
      `.execute(tx);
      return result.rows;
    });
  } catch (err) {
    if (isMissingRetryHelperFunction(err)) {
      return { scanned: 0, retried: 0, completed: 0, failed: 0 };
    }
    throw err;
  }

  const nowMs = Date.now();
  const failedCutoffMs = nowMs - cooldownMinutes * 60_000;
  const stuckPendingCutoffMs = nowMs - 5 * 60_000;
  const staleRunningCutoffMs = nowMs - 20 * 60_000;
  let retried = 0;
  let completed = 0;
  let failed = 0;

  for (const row of candidates.slice(0, limit)) {
    const state = row.state ?? "FAILED";
    if (state !== "FAILED" && state !== "PENDING" && state !== "RUNNING") continue;
    const attempts = row.failed_attempts == null ? 0 : Number(row.failed_attempts);
    if (!Number.isFinite(attempts) || attempts >= maxAttempts) continue;
    if (row.last_updated_at != null) {
      const updatedMs = new Date(row.last_updated_at).getTime();
      const cutoffMs =
        state === "RUNNING" ? staleRunningCutoffMs : state === "PENDING" ? stuckPendingCutoffMs : failedCutoffMs;
      if (Number.isFinite(updatedMs) && updatedMs >= cutoffMs) continue;
    }

    try {
      const outcome = await runErasureDag(row.request_id, opts.runtime);
      if (outcome.status === "SKIPPED") continue;
      retried += 1;
      if (outcome.status === "COMPLETED") {
        completed += 1;
      } else {
        failed += 1;
      }
    } catch {
      retried += 1;
      failed += 1;
    }
  }

  return {
    scanned: candidates.length,
    retried,
    completed,
    failed,
  };
}
