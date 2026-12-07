import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { withStorageScopePrefix } from "@posthumous/store-scope";
import { ServiceError } from "../../src/errors";
import { ERASURE_HEARTBEAT_MS, type ErasureDagDb, type ErasureTestRuntime } from "../../src/erasure";

/**
 * Named mocks for this unit test suite (AGENTS.md invariant 8):
 * - `@posthumous/db` is replaced by a mock actor/job transaction driver so `requestSubjectErasure`,
 *   `listSubjectErasures`, and `expireDueExports` exercise real step-up, ABAC, lifecycle transition, and
 *   fail-closed logic without touching any live Neon database.
 * - `runErasureDag` uses named mock doubles injected through `configureErasureRuntimeForTests` or the
 *   test-only `runtime` parameter.
 */

const WS = "00000000-0000-4000-8000-0000000000a1";
const SUBJECT = "00000000-0000-4000-8000-0000000000a2";
const SELF_ACCOUNT = "00000000-0000-4000-8000-0000000000a3";
const VIEWER_ACCOUNT = "00000000-0000-4000-8000-0000000000a4";
const EXECUTOR_ACCOUNT = "00000000-0000-4000-8000-0000000000a5";
const REQ_ID = "00000000-0000-4000-8000-0000000000b1";
const REPLICA_1 = "00000000-0000-4000-8000-0000000000c1";
const REPLICA_2 = "00000000-0000-4000-8000-0000000000c2";
const EXPORT_EXPIRED = "00000000-0000-4000-8000-0000000000d1";
const EXPORT_ORPHAN = "00000000-0000-4000-8000-0000000000d2";

type MockDbState = {
  hasFreshStepUp: boolean;
  subjectLifecycle: string;
  subjectPolicyEpoch: number;
  subjectDisplayName: string;
  rolesByAccount: Record<string, string[]>;
  existingActiveErasure: boolean;
  insertedErasureRequests: Array<Record<string, unknown>>;
  insertedErasureTasks: Array<Record<string, unknown>>;
  updatedSubjects: Array<Record<string, unknown>>;
  auditEventsInserted: number;
  listedErasureRequests: Array<Record<string, unknown>>;
  listedErasureTasks: Array<Record<string, unknown>>;
  // Export expiry mock state
  dueExports: Array<{ export_id: string; bucket: string | null; object_key: string }>;
  orphanedExports: Array<{ export_id: string; bucket: string | null; object_key: string }>;
  orphanFnMissing42883: boolean;
  markedExpired: string[];
  clearedOrphans: string[];
  // Retryable failed erasure mock state
  retryableErasures: Array<{
    request_id: string;
    state?: string;
    failed_attempts?: number;
    last_updated_at?: Date | string;
  }>;
  retryFnMissing42883: boolean;
  lastRetryQueryArgs: unknown[];
};

let mockState: MockDbState;

function resetMockState(): void {
  mockState = {
    hasFreshStepUp: true,
    subjectLifecycle: "ACTIVE_MEMORIAL",
    subjectPolicyEpoch: 7,
    subjectDisplayName: "Nguyen Van Minh (Private Name)",
    rolesByAccount: {
      [SELF_ACCOUNT]: ["SUBJECT"],
      [VIEWER_ACCOUNT]: ["VIEWER"],
      [EXECUTOR_ACCOUNT]: ["EXECUTOR"],
    },
    existingActiveErasure: false,
    insertedErasureRequests: [],
    insertedErasureTasks: [],
    updatedSubjects: [],
    auditEventsInserted: 0,
    listedErasureRequests: [],
    listedErasureTasks: [],
    dueExports: [],
    orphanedExports: [],
    orphanFnMissing42883: false,
    markedExpired: [],
    clearedOrphans: [],
    retryableErasures: [],
    retryFnMissing42883: false,
    lastRetryQueryArgs: [],
  };
}

function createMockActorTx(accountId: string) {
  let reqCounter = 0;

  return {
    _raw: async (strings: TemplateStringsArray, _values: unknown[]) => {
      const text = strings.join(" ");
      if (text.includes("insert into audit_events")) {
        mockState.auditEventsInserted += 1;
        return { rows: [] };
      }
      if (text.includes("app.bump_policy_epoch")) {
        mockState.subjectPolicyEpoch += 1;
        return { rows: [{ epoch: mockState.subjectPolicyEpoch }] };
      }
      return { rows: [] };
    },
    selectFrom(table: string) {
      const filters: Array<[string, string, unknown]> = [];
      const chain: Record<string, unknown> = {
        select: () => chain,
        selectAll: () => chain,
        where: (col: string, op: string, val: unknown) => {
          filters.push([col, op, val]);
          return chain;
        },
        orderBy: () => chain,
        limit: () => chain,
        forUpdate: () => chain,
        executeTakeFirst: async () => {
          if (table === "step_up_grants") {
            return mockState.hasFreshStepUp ? { expires_at: new Date(Date.now() + 60_000) } : undefined;
          }
          if (table === "subjects") {
            return {
              id: SUBJECT,
              workspace_id: WS,
              owner_account_id: SELF_ACCOUNT,
              lifecycle_state: mockState.subjectLifecycle,
              frozen_from_state: null,
              deceased_attested_at: null,
              display_name: mockState.subjectDisplayName,
              policy_epoch: mockState.subjectPolicyEpoch,
            };
          }
          if (table === "erasure_requests") {
            return mockState.existingActiveErasure ? { id: REQ_ID } : undefined;
          }
          return undefined;
        },
        executeTakeFirstOrThrow: async () => {
          if (table === "accounts") {
            return { adult_attested_at: new Date("2025-01-01T00:00:00.000Z") };
          }
          throw new Error(`Unexpected executeTakeFirstOrThrow on ${table}`);
        },
        execute: async () => {
          if (table === "memberships") {
            const roles = mockState.rolesByAccount[accountId] ?? [];
            return roles.map((role) => ({ role, subject_id: SUBJECT }));
          }
          if (table === "consent_state") return [];
          if (table === "grants") return [];
          if (table === "audience_members") return [];
          if (table === "erasure_requests") return mockState.listedErasureRequests;
          if (table === "erasure_tasks") return mockState.listedErasureTasks;
          return [];
        },
      };
      return chain;
    },
    updateTable(table: string) {
      let patch: Record<string, unknown> = {};
      const chain: Record<string, unknown> = {
        set: (values: Record<string, unknown>) => {
          patch = values;
          return chain;
        },
        where: () => chain,
        returning: () => chain,
        executeTakeFirstOrThrow: async () => {
          if (table === "subjects") {
            mockState.updatedSubjects.push(patch);
            if (typeof patch.lifecycle_state === "string") {
              mockState.subjectLifecycle = patch.lifecycle_state;
              mockState.subjectPolicyEpoch += 1;
            }
            return { policy_epoch: mockState.subjectPolicyEpoch };
          }
          throw new Error(`Unexpected updateTable on ${table}`);
        },
      };
      return chain;
    },
    insertInto(table: string) {
      let values: Record<string, unknown> = {};
      const chain: Record<string, unknown> = {
        values: (v: Record<string, unknown>) => {
          values = v;
          return chain;
        },
        returning: () => chain,
        executeTakeFirstOrThrow: async () => {
          if (table === "erasure_requests") {
            reqCounter += 1;
            const id = reqCounter === 1 ? REQ_ID : `00000000-0000-4000-8000-0000000000b${reqCounter}`;
            mockState.insertedErasureRequests.push({ id, ...values });
            return { id };
          }
          throw new Error(`Unexpected insertInto returning on ${table}`);
        },
        execute: async () => {
          if (table === "erasure_tasks") {
            mockState.insertedErasureTasks.push(values);
            return [];
          }
          return [];
        },
      };
      return chain;
    },
  };
}

function createMockJobTx() {
  return {
    _raw: async (strings: TemplateStringsArray, values: unknown[]) => {
      const text = strings.join(" ");
      if (text.includes("app.due_export_objects")) {
        return { rows: mockState.dueExports };
      }
      if (text.includes("app.mark_export_expired")) {
        mockState.markedExpired.push(String(values[0]));
        return { rows: [{ ok: true }] };
      }
      if (text.includes("app.due_orphaned_export_objects")) {
        if (mockState.orphanFnMissing42883) {
          const err = Object.assign(new Error("function app.due_orphaned_export_objects(integer) does not exist"), {
            code: "42883",
          });
          throw err;
        }
        return { rows: mockState.orphanedExports };
      }
      if (text.includes("app.clear_orphaned_export_object")) {
        mockState.clearedOrphans.push(String(values[0]));
        return { rows: [{ ok: true }] };
      }
      if (text.includes("app.due_retryable_erasure_requests")) {
        mockState.lastRetryQueryArgs = values;
        if (mockState.retryFnMissing42883) {
          const err = Object.assign(
            new Error("function app.due_retryable_erasure_requests(integer, integer, integer) does not exist"),
            { code: "42883" },
          );
          throw err;
        }
        return { rows: mockState.retryableErasures };
      }
      return { rows: [] };
    },
  };
}

vi.mock("@posthumous/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@posthumous/db")>();
  const mockSql = (strings: TemplateStringsArray, ...values: unknown[]) => ({
    strings,
    values,
    execute: async (tx: { _raw: (s: TemplateStringsArray, v: unknown[]) => Promise<{ rows: unknown[] }> }) =>
      tx._raw(strings, values),
  });
  return {
    ...actual,
    hasStepUpSessionColumns: async () => true,
    hasSubjectConsentStatesFn: async () => false,
    hasErasureTaskDeletedCount: async () => true,
    sql: mockSql,
    withActor: async (actor: { accountId: string }, fn: (tx: unknown) => unknown) => fn(createMockActorTx(actor.accountId)),
    withJob: async (_scope: unknown, fn: (tx: unknown) => unknown) => fn(createMockJobTx()),
  };
});

const {
  ERASURE_TASK_ORDER,
  configureErasureRuntimeForTests,
  listSubjectErasures,
  requestSubjectErasure,
  retryRetryableFailedErasures,
  runErasureDag,
} = await import("../../src/erasure");
const { expireDueExports } = await import("../../src/export-expiry");

/** Builds a deterministic in-memory mock DAG driver for testing execution order and fail-closed behaviour. */
function makeMockDagHarness(overrides?: {
  claim?: { workspaceId: string; subjectId: string; scope: string } | null;
  replicas?: Array<{ id: string; state: string; providerId: string; opaqueProviderRef: string | null }>;
  storageRefs?: Array<{ key: string; bucket?: string }>;
  prefixObjects?: Record<string, Array<{ key: string }>>;
  failVoiceOnId?: string;
  failStorageOnKey?: string;
  failPostgres?: boolean;
  /** Keys that a previous attempt already removed: the storage receipt reports existed: false. */
  alreadyGone?: string[];
  /** Task rows shared across attempts, so a retry sees the durable counts of the first attempt. */
  sharedTasks?: Array<{ id: string; targetType: string; state: string; deletedCount: number }>;
}) {
  const timeline: string[] = [];
  const touches: string[] = [];
  const taskCompletions: Array<{ taskId: string; stage: string; status: string; errorCode: string | null }> = [];
  const finalisedPayloads: Array<Record<string, unknown>> = [];
  const deletedVoiceIds: string[] = [];
  const deletedStorageKeys: string[] = [];
  let subjectState: "DELETION_PENDING" | "DELETED" = "DELETION_PENDING";

  const tasks = overrides?.sharedTasks ?? [
    { id: "00000000-0000-4000-8000-000000000101", targetType: "voice_replicas", state: "PENDING", deletedCount: 0 },
    { id: "00000000-0000-4000-8000-000000000102", targetType: "storage_objects", state: "PENDING", deletedCount: 0 },
    { id: "00000000-0000-4000-8000-000000000103", targetType: "postgres_records", state: "PENDING", deletedCount: 0 },
    { id: "00000000-0000-4000-8000-000000000104", targetType: "deletion_ledger", state: "PENDING", deletedCount: 0 },
  ];

  const db: ErasureDagDb = {
    claimRequest: async () => {
      timeline.push("claim");
      return overrides?.claim === undefined ? { workspaceId: WS, subjectId: SUBJECT, scope: "SUBJECT" } : overrides.claim;
    },
    listTasks: async () => tasks.map((t) => ({ ...t })),
    listReplicas: async () =>
      overrides?.replicas ?? [
        { id: REPLICA_1, state: "ACTIVE", providerId: "fish_audio", opaqueProviderRef: "fish_audio:ref-1" },
        { id: REPLICA_2, state: "SUSPENDED", providerId: "elevenlabs", opaqueProviderRef: "elevenlabs:ref-2" },
      ],
    markReplicaDeleting: async (_scope, replicaId) => {
      timeline.push(`replica:deleting:${replicaId}`);
    },
    markReplicaDeleted: async (_scope, replicaId) => {
      timeline.push(`replica:deleted:${replicaId}`);
    },
    listStorageRefs: async () =>
      overrides?.storageRefs ?? [
        { key: `ws/${WS}/originals/blob-1`, bucket: "posthumous-bucket" },
        { key: `ws/${WS}/voice/${SUBJECT}/sample-1.wav` },
      ],
    purgePostgresRecords: async () => {
      timeline.push("stage:postgres_records");
      if (overrides?.failPostgres) throw new Error("mock postgres purge failure");
    },
    completeTask: async (_scope, taskId, status, errorCode = null, deletedCount = 0) => {
      const task = tasks.find((t) => t.id === taskId);
      if (task) {
        task.state = status;
        task.deletedCount += deletedCount;
      }
      taskCompletions.push({ taskId, stage: task?.targetType ?? "unknown", status, errorCode });
      timeline.push(`task:${task?.targetType ?? "unknown"}:${status}`);
    },
    finaliseRequest: async (_scope, input) => {
      timeline.push("stage:deletion_ledger");
      finalisedPayloads.push({ ...input });
      subjectState = "DELETED";
      return { policyEpoch: 12 };
    },
    touchRequest: async (_scope, requestId) => {
      touches.push(requestId);
    },
  };

  const runtime: ErasureTestRuntime = {
    db,
    removeVoiceReplica: async (input) => {
      timeline.push(`stage:voice_replicas:${input.replicaId}`);
      if (overrides?.failVoiceOnId && input.replicaId === overrides.failVoiceOnId) {
        throw new Error("mock provider outage");
      }
      deletedVoiceIds.push(input.replicaId);
    },
    listStorageObjects: async ({ prefix }) => overrides?.prefixObjects?.[prefix] ?? [],
    deleteStorageObject: async (input) => {
      timeline.push(`stage:storage_objects:${input.key}`);
      if (overrides?.failStorageOnKey && input.key === overrides.failStorageOnKey) {
        throw new Error("mock storage outage");
      }
      deletedStorageKeys.push(input.key);
      return { bucket: input.bucket ?? "posthumous-bucket", key: input.key, bytes: 1, existed: !(overrides?.alreadyGone ?? []).includes(input.key), deletedAt: "2026-12-07T00:00:00.000Z" };
    },
  };

  return {
    runtime,
    touches,
    tasks,
    timeline,
    taskCompletions,
    finalisedPayloads,
    deletedVoiceIds,
    deletedStorageKeys,
    getSubjectState: () => subjectState,
  };
}

beforeEach(() => {
  resetMockState();
  configureErasureRuntimeForTests(null);
});

afterEach(() => {
  vi.unstubAllEnvs();
  configureErasureRuntimeForTests(null);
});

describe("requestSubjectErasure: step-up, ABAC, and task enqueueing", () => {
  it("refuses with step_up_required when no fresh step-up grant exists", async () => {
    mockState.hasFreshStepUp = false;

    await expect(
      requestSubjectErasure({ accountId: SELF_ACCOUNT, traceId: "trace-1" }, { subjectId: SUBJECT }),
    ).rejects.toMatchObject({ code: "step_up_required", message: "step_up_required" });

    expect(mockState.updatedSubjects).toHaveLength(0);
    expect(mockState.insertedErasureRequests).toHaveLength(0);
    expect(mockState.insertedErasureTasks).toHaveLength(0);
  });

  it("refuses with forbidden when the caller lacks ABAC erase authority (VIEWER)", async () => {
    await expect(
      requestSubjectErasure({ accountId: VIEWER_ACCOUNT, traceId: "trace-2" }, { subjectId: SUBJECT }),
    ).rejects.toMatchObject({ code: "forbidden", message: "role_insufficient" });

    expect(mockState.updatedSubjects).toHaveLength(0);
    expect(mockState.insertedErasureRequests).toHaveLength(0);
  });

  it("refuses an EXECUTOR without deletion authorisation via ABAC", async () => {
    await expect(
      requestSubjectErasure({ accountId: EXECUTOR_ACCOUNT, traceId: "trace-3" }, { subjectId: SUBJECT }),
    ).rejects.toMatchObject({ code: "forbidden", message: "deletion_not_granted" });

    expect(mockState.updatedSubjects).toHaveLength(0);
    expect(mockState.insertedErasureRequests).toHaveLength(0);
  });

  it("transitions subject to DELETION_PENDING, bumps policy_epoch, and queues ordered DAG tasks", async () => {
    const result = await requestSubjectErasure(
      { accountId: SELF_ACCOUNT, traceId: "trace-4" },
      { subjectId: SUBJECT, reason: "family request" },
    );

    expect(result).toMatchObject({
      erasureRequestId: REQ_ID,
      subjectId: SUBJECT,
      state: "PENDING",
      policyEpoch: 8,
    });
    expect(result.requestId).toMatch(/^[0-9a-f-]{36}$/i);

    expect(mockState.subjectLifecycle).toBe("DELETION_PENDING");
    expect(mockState.insertedErasureRequests).toHaveLength(1);
    expect(mockState.insertedErasureRequests[0]).toMatchObject({
      workspace_id: WS,
      subject_id: SUBJECT,
      requester_id: SELF_ACCOUNT,
      scope: "SUBJECT",
      target_id: SUBJECT,
      state: "PENDING",
      reason: "family request",
    });

    expect(mockState.insertedErasureTasks.map((t) => t.target_type)).toEqual([...ERASURE_TASK_ORDER]);
    expect(mockState.insertedErasureTasks.every((t) => t.state === "PENDING")).toBe(true);
    expect(mockState.auditEventsInserted).toBe(1);
  });

  it("refuses when an erasure request is already in progress", async () => {
    mockState.existingActiveErasure = true;
    await expect(
      requestSubjectErasure({ accountId: SELF_ACCOUNT }, { subjectId: SUBJECT }),
    ).rejects.toMatchObject({ code: "conflict", message: "erasure_in_progress" });
  });
});

describe("listSubjectErasures: ABAC read_deletion_status and task ordering", () => {
  it("allows SUBJECT to read deletion status even after subject is DELETED", async () => {
    mockState.subjectLifecycle = "DELETED";
    mockState.listedErasureRequests = [
      {
        id: REQ_ID,
        subject_id: SUBJECT,
        scope: "SUBJECT",
        state: "COMPLETED",
        created_at: new Date("2026-12-05T10:00:00.000Z"),
        completed_at: new Date("2026-12-05T10:01:00.000Z"),
      },
    ];
    mockState.listedErasureTasks = [
      {
        id: "t4",
        erasure_request_id: REQ_ID,
        target_type: "deletion_ledger",
        state: "COMPLETED",
        attempts: 1,
        updated_at: new Date("2026-12-05T10:01:00.000Z"),
      },
      {
        id: "t1",
        erasure_request_id: REQ_ID,
        target_type: "voice_replicas",
        state: "COMPLETED",
        attempts: 1,
        updated_at: new Date("2026-12-05T10:00:10.000Z"),
      },
    ];

    const list = await listSubjectErasures({ accountId: SELF_ACCOUNT }, SUBJECT);
    expect(list).toHaveLength(1);
    expect(list[0]?.tasks.map((t) => t.stage)).toEqual(["voice_replicas", "deletion_ledger"]);
  });

  it("refuses VIEWER from reading deletion status", async () => {
    await expect(listSubjectErasures({ accountId: VIEWER_ACCOUNT }, SUBJECT)).rejects.toBeInstanceOf(ServiceError);
  });
});

describe("runErasureDag: ordered execution, fail-closed guarantees, and zero-content ledger", () => {
  it("executes stages in strict order voice_replicas -> storage_objects -> postgres_records -> deletion_ledger", async () => {
    const sampleKey = withStorageScopePrefix(`ws/${WS}/voice/${SUBJECT}/sample-1.wav`);
    const cacheKey = withStorageScopePrefix(`ws/${WS}/voice/${SUBJECT}/cache/abc.mp3`);
    const exportKey = withStorageScopePrefix(`ws/${WS}/subjects/${SUBJECT}/exports/exp-1.zip`);
    const voicePrefix = withStorageScopePrefix(`ws/${WS}/voice/${SUBJECT}/`);
    const subjectPrefix = withStorageScopePrefix(`ws/${WS}/subjects/${SUBJECT}/`);

    const harness = makeMockDagHarness({
      storageRefs: [
        { key: withStorageScopePrefix(`ws/${WS}/originals/blob-1`), bucket: "posthumous-bucket" },
        { key: sampleKey },
      ],
      prefixObjects: {
        [voicePrefix]: [
          { key: sampleKey }, // duplicate: must be deduplicated
          { key: cacheKey },
        ],
        [subjectPrefix]: [{ key: exportKey }],
      },
    });

    const result = await runErasureDag(REQ_ID, harness.runtime);

    expect(result).toEqual({
      status: "COMPLETED",
      erasureRequestId: REQ_ID,
      subjectId: SUBJECT,
      deletedObjects: 4,
      deletedReplicas: 2,
      policyEpoch: 12,
    });
    expect(harness.getSubjectState()).toBe("DELETED");
    expect(harness.deletedVoiceIds).toEqual([REPLICA_1, REPLICA_2]);
    expect(harness.deletedStorageKeys).toHaveLength(4);

    // Verify strict stage ordering in timeline.
    const voiceDone = harness.timeline.indexOf("task:voice_replicas:COMPLETED");
    const firstStorage = harness.timeline.findIndex((e) => e.startsWith("stage:storage_objects:"));
    const storageDone = harness.timeline.indexOf("task:storage_objects:COMPLETED");
    const pgStart = harness.timeline.indexOf("stage:postgres_records");
    const pgDone = harness.timeline.indexOf("task:postgres_records:COMPLETED");
    const ledgerStart = harness.timeline.indexOf("stage:deletion_ledger");

    expect(voiceDone).toBeGreaterThan(-1);
    expect(firstStorage).toBeGreaterThan(voiceDone);
    expect(storageDone).toBeGreaterThan(firstStorage);
    expect(pgStart).toBeGreaterThan(storageDone);
    expect(pgDone).toBeGreaterThan(pgStart);
    expect(ledgerStart).toBeGreaterThan(pgDone);
  });

  it("records zero subject content in deletion_ledger finalisation payload (counts and UUIDs only)", async () => {
    const harness = makeMockDagHarness();
    const result = await runErasureDag(REQ_ID, harness.runtime);
    expect(result.status).toBe("COMPLETED");

    expect(harness.finalisedPayloads).toHaveLength(1);
    const payload = harness.finalisedPayloads[0]!;
    expect(Object.keys(payload).sort()).toEqual(["deletedObjects", "deletedReplicas", "requestId", "subjectId"]);
    const serialised = JSON.stringify(payload);
    expect(serialised).not.toContain("Nguyen");
    expect(serialised).not.toContain("Private Name");
    expect(serialised).not.toContain("reason");
    expect(serialised).not.toContain("transcript");
    expect(serialised).not.toContain("fish_audio");
  });

  it("fails closed if provider voice deletion fails: never deletes storage, never purges DB, never marks DELETED", async () => {
    const harness = makeMockDagHarness({ failVoiceOnId: REPLICA_2 });

    const result = await runErasureDag(REQ_ID, harness.runtime);

    expect(result).toEqual({
      status: "FAILED",
      erasureRequestId: REQ_ID,
      subjectId: SUBJECT,
      failedStage: "voice_replicas",
      errorCode: "voice_delete_failed",
      deletedObjects: 0,
      deletedReplicas: 1,
    });
    expect(harness.getSubjectState()).toBe("DELETION_PENDING");
    expect(harness.finalisedPayloads).toHaveLength(0);
    expect(harness.deletedStorageKeys).toHaveLength(0);
    expect(harness.timeline).not.toContain("stage:postgres_records");
    expect(harness.timeline).not.toContain("stage:deletion_ledger");
    expect(harness.taskCompletions).toEqual([
      {
        taskId: "00000000-0000-4000-8000-000000000101",
        stage: "voice_replicas",
        status: "FAILED",
        errorCode: "voice_delete_failed",
      },
    ]);
  });

  it("fails closed if S3 object deletion fails: never purges DB and never finalises/marks DELETED", async () => {
    const failingKey = `ws/${WS}/originals/blob-1`;
    const harness = makeMockDagHarness({ failStorageOnKey: failingKey });

    const result = await runErasureDag(REQ_ID, harness.runtime);

    expect(result).toEqual({
      status: "FAILED",
      erasureRequestId: REQ_ID,
      subjectId: SUBJECT,
      failedStage: "storage_objects",
      errorCode: "storage_delete_failed",
      deletedObjects: 0,
      deletedReplicas: 2,
    });
    expect(harness.getSubjectState()).toBe("DELETION_PENDING");
    expect(harness.finalisedPayloads).toHaveLength(0);
    expect(harness.timeline).not.toContain("stage:postgres_records");
    expect(harness.timeline).not.toContain("stage:deletion_ledger");
    expect(harness.taskCompletions).toContainEqual({
      taskId: "00000000-0000-4000-8000-000000000102",
      stage: "storage_objects",
      status: "FAILED",
      errorCode: "storage_delete_failed",
    });
  });

  it("fails closed if Postgres purge fails: never calls finaliseRequest", async () => {
    const harness = makeMockDagHarness({ failPostgres: true });

    const result = await runErasureDag(REQ_ID, harness.runtime);

    expect(result.status).toBe("FAILED");
    if (result.status === "FAILED") {
      expect(result.failedStage).toBe("postgres_records");
      expect(result.errorCode).toBe("postgres_purge_failed");
    }
    expect(harness.getSubjectState()).toBe("DELETION_PENDING");
    expect(harness.finalisedPayloads).toHaveLength(0);
  });

  it("returns SKIPPED when the erasure request cannot be claimed", async () => {
    const harness = makeMockDagHarness({ claim: null });
    const result = await runErasureDag(REQ_ID, harness.runtime);
    expect(result).toEqual({ status: "SKIPPED", erasureRequestId: REQ_ID });
    expect(harness.finalisedPayloads).toHaveLength(0);
  });
});

describe("Invariant 8: production mock rejection", () => {
  it("rejects configureErasureRuntimeForTests when NODE_ENV is production", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(() => configureErasureRuntimeForTests({ deleteStorageObject: vi.fn() })).toThrow(
      /mock adapters are rejected/i,
    );
  });

  it("rejects configureErasureRuntimeForTests when VITEST is unset", () => {
    vi.stubEnv("VITEST", "");
    expect(() => configureErasureRuntimeForTests({ deleteStorageObject: vi.fn() })).toThrow(
      /mock adapters are rejected/i,
    );
  });

  it("rejects inline mock runtime passed to runErasureDag in production", async () => {
    const harness = makeMockDagHarness();
    vi.stubEnv("NODE_ENV", "production");
    await expect(runErasureDag(REQ_ID, harness.runtime)).rejects.toThrow(/mock adapters are rejected/i);
  });

  it("rejects previously configured test runtime if NODE_ENV switches to production", async () => {
    const harness = makeMockDagHarness();
    configureErasureRuntimeForTests(harness.runtime);
    vi.stubEnv("NODE_ENV", "production");
    await expect(runErasureDag(REQ_ID)).rejects.toThrow(/mock adapters are rejected/i);
  });
});

describe("expireDueExports: orphaned-export sweep (migration 0040)", () => {
  it("sweeps both expired exports and orphaned FAILED/stale export objects", async () => {
    mockState.dueExports = [{ export_id: EXPORT_EXPIRED, bucket: "b1", object_key: "exports/expired.zip" }];
    mockState.orphanedExports = [{ export_id: EXPORT_ORPHAN, bucket: "b1", object_key: "exports/orphan-stale.zip" }];

    const deleted: string[] = [];
    const mockDelete = async (input: { key: string }) => {
      deleted.push(input.key);
    };

    const result = await expireDueExports(25, { deleteObject: mockDelete });

    expect(result).toEqual({ expired: 1, failed: 0, orphansSwept: 1 });
    expect(deleted).toEqual(["exports/expired.zip", "exports/orphan-stale.zip"]);
    expect(mockState.markedExpired).toEqual([EXPORT_EXPIRED]);
    expect(mockState.clearedOrphans).toEqual([EXPORT_ORPHAN]);
  });

  it("degrades gracefully without failing when migration 0040 is not yet applied (PG 42883)", async () => {
    mockState.dueExports = [{ export_id: EXPORT_EXPIRED, bucket: "b1", object_key: "exports/expired.zip" }];
    mockState.orphanFnMissing42883 = true;

    const result = await expireDueExports(25, { deleteObject: async () => undefined });

    expect(result).toEqual({ expired: 1, failed: 0, orphansSwept: 0 });
    expect(mockState.markedExpired).toEqual([EXPORT_EXPIRED]);
  });
});

describe("retryRetryableFailedErasures: transient FAILED erasure retry (Wave 13C)", () => {
  const REQ_ELIGIBLE = "00000000-0000-4000-8000-0000000000e1";
  const REQ_EXHAUSTED = "00000000-0000-4000-8000-0000000000e2";
  const REQ_COMPLETED = "00000000-0000-4000-8000-0000000000e3";
  const REQ_RUNNING = "00000000-0000-4000-8000-0000000000e4";
  const REQ_COOLING = "00000000-0000-4000-8000-0000000000e5";
  const REQ_STILL_FAILING = "00000000-0000-4000-8000-0000000000e6";

  it("retries eligible FAILED erasures, respects maxAttempts and cooldown, and skips COMPLETED/RUNNING", async () => {
    const tenMinutesAgo = new Date(Date.now() - 10 * 60_000).toISOString();
    const oneMinuteAgo = new Date(Date.now() - 60_000).toISOString();

    mockState.retryableErasures = [
      { request_id: REQ_ELIGIBLE, state: "FAILED", failed_attempts: 2, last_updated_at: tenMinutesAgo },
      { request_id: REQ_EXHAUSTED, state: "FAILED", failed_attempts: 5, last_updated_at: tenMinutesAgo },
      { request_id: REQ_COMPLETED, state: "COMPLETED", failed_attempts: 1, last_updated_at: tenMinutesAgo },
      { request_id: REQ_RUNNING, state: "RUNNING", failed_attempts: 1, last_updated_at: tenMinutesAgo },
      { request_id: REQ_COOLING, state: "FAILED", failed_attempts: 1, last_updated_at: oneMinuteAgo },
    ];

    const claimedIds: string[] = [];
    const harness = makeMockDagHarness();
    const originalClaim = harness.runtime.db!.claimRequest;
    harness.runtime.db!.claimRequest = async (id) => {
      claimedIds.push(id);
      return originalClaim(id);
    };

    const summary = await retryRetryableFailedErasures({
      limit: 10,
      maxAttempts: 5,
      cooldownMinutes: 5,
      runtime: harness.runtime,
    });

    expect(mockState.lastRetryQueryArgs).toEqual([10, 5, 5]);
    expect(claimedIds).toEqual([REQ_ELIGIBLE]);
    expect(summary).toEqual({
      scanned: 5,
      retried: 1,
      completed: 1,
      failed: 0,
    });
    expect(harness.getSubjectState()).toBe("DELETED");
  });

  it("reports mixed completed and failed retries without aborting the batch", async () => {
    const tenMinutesAgo = new Date(Date.now() - 10 * 60_000).toISOString();
    mockState.retryableErasures = [
      { request_id: REQ_STILL_FAILING, state: "FAILED", failed_attempts: 1, last_updated_at: tenMinutesAgo },
      { request_id: REQ_ELIGIBLE, state: "FAILED", failed_attempts: 2, last_updated_at: tenMinutesAgo },
    ];

    let activeReq = "";
    const harness = makeMockDagHarness();
    const originalClaim = harness.runtime.db!.claimRequest;
    harness.runtime.db!.claimRequest = async (id) => {
      activeReq = id;
      return originalClaim(id);
    };
    const originalRemoveVoice = harness.runtime.removeVoiceReplica!;
    harness.runtime.removeVoiceReplica = async (input) => {
      if (activeReq === REQ_STILL_FAILING) {
        throw new Error("transient provider 503");
      }
      return originalRemoveVoice(input);
    };

    const summary = await retryRetryableFailedErasures({ limit: 5, runtime: harness.runtime });

    expect(summary).toEqual({
      scanned: 2,
      retried: 2,
      completed: 1,
      failed: 1,
    });
  });

  it("degrades gracefully when migration 0044 helper function is not yet applied (PG 42883)", async () => {
    mockState.retryFnMissing42883 = true;
    const summary = await retryRetryableFailedErasures({ limit: 3 });
    expect(summary).toEqual({ scanned: 0, retried: 0, completed: 0, failed: 0 });
  });

  it("reclaims stuck PENDING (>5 min) and stale RUNNING (>20 min) requests in retryRetryableFailedErasures", async () => {
    const tenMinutesAgo = new Date(Date.now() - 10 * 60_000).toISOString();
    const thirtyMinutesAgo = new Date(Date.now() - 30 * 60_000).toISOString();
    const freshPending = new Date(Date.now() - 2 * 60_000).toISOString();

    const REQ_STUCK_PENDING = "00000000-0000-4000-8000-0000000000f1";
    const REQ_STALE_RUNNING = "00000000-0000-4000-8000-0000000000f2";
    const REQ_FRESH_PENDING = "00000000-0000-4000-8000-0000000000f3";

    mockState.retryableErasures = [
      { request_id: REQ_STUCK_PENDING, state: "PENDING", failed_attempts: 0, last_updated_at: tenMinutesAgo },
      { request_id: REQ_STALE_RUNNING, state: "RUNNING", failed_attempts: 1, last_updated_at: thirtyMinutesAgo },
      { request_id: REQ_FRESH_PENDING, state: "PENDING", failed_attempts: 0, last_updated_at: freshPending },
    ];

    const claimedIds: string[] = [];
    const harness = makeMockDagHarness();
    const originalClaim = harness.runtime.db!.claimRequest;
    harness.runtime.db!.claimRequest = async (id) => {
      claimedIds.push(id);
      return originalClaim(id);
    };

    const summary = await retryRetryableFailedErasures({ limit: 10, runtime: harness.runtime });
    expect(claimedIds).toEqual([REQ_STUCK_PENDING, REQ_STALE_RUNNING]);
    expect(summary).toEqual({ scanned: 3, retried: 2, completed: 2, failed: 0 });
  });
});

describe("erasure storage counts and heartbeat (Wave 18, review R3/R4)", () => {
  const KEYS = [
    `ws/${WS}/originals/blob-a`,
    `ws/${WS}/originals/blob-b`,
    `ws/${WS}/originals/blob-c`,
  ];

  it("keeps partial progress on a failed storage stage and counts only objects that existed on retry", async () => {
    const sharedTasks = [
      { id: "00000000-0000-4000-8000-000000000101", targetType: "voice_replicas", state: "COMPLETED", deletedCount: 0 },
      { id: "00000000-0000-4000-8000-000000000102", targetType: "storage_objects", state: "PENDING", deletedCount: 0 },
      { id: "00000000-0000-4000-8000-000000000103", targetType: "postgres_records", state: "PENDING", deletedCount: 0 },
      { id: "00000000-0000-4000-8000-000000000104", targetType: "deletion_ledger", state: "PENDING", deletedCount: 0 },
    ];
    const storageRefs = KEYS.map((key) => ({ key }));

    // Attempt 1: blob-a is removed, blob-b fails.
    const first = makeMockDagHarness({ storageRefs, sharedTasks, failStorageOnKey: KEYS[1]! });
    const failed = await runErasureDag(REQ_ID, first.runtime);
    expect(failed).toMatchObject({ status: "FAILED", failedStage: "storage_objects", deletedObjects: 1 });
    expect(sharedTasks.find((t) => t.targetType === "storage_objects")?.deletedCount).toBe(1);

    // Attempt 2: blob-a is already gone (retry sees existed: false), blob-b and blob-c are removed now.
    const second = makeMockDagHarness({ storageRefs, sharedTasks, alreadyGone: [KEYS[0]!] });
    const completed = await runErasureDag(REQ_ID, second.runtime);
    expect(completed.status).toBe("COMPLETED");
    // Durable total is the true number of removals across both attempts: a, b, c. Not 1 + 3 and not 2.
    expect(sharedTasks.find((t) => t.targetType === "storage_objects")?.deletedCount).toBe(3);
    expect(completed).toMatchObject({ status: "COMPLETED", deletedObjects: 3 });
  });

  it("touches the request while a long storage stage makes progress, so the stale reclaim never fires", async () => {
    const base = 1_000_000;
    let calls = 0;
    const nowSpy = vi.spyOn(Date, "now").mockImplementation(() => base + (calls++) * (ERASURE_HEARTBEAT_MS + 1));
    try {
      const harness = makeMockDagHarness({ storageRefs: KEYS.map((key) => ({ key })) });
      const result = await runErasureDag(REQ_ID, harness.runtime);
      expect(result.status).toBe("COMPLETED");
      expect(harness.touches.length).toBeGreaterThanOrEqual(1);
      expect(harness.touches.every((id) => id === REQ_ID)).toBe(true);
    } finally {
      nowSpy.mockRestore();
    }
  });

  it("does not touch the request for a fast stage", async () => {
    const harness = makeMockDagHarness({ storageRefs: KEYS.map((key) => ({ key })) });
    await runErasureDag(REQ_ID, harness.runtime);
    expect(harness.touches).toEqual([]);
  });
});
