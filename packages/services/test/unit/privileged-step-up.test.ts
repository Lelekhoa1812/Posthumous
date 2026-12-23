import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryKeyStateStore, loadSpeechKeys } from "@posthumous/voice";
import { ServiceError } from "../../src/errors";

/**
 * Named mocks for Wave 6A security hardening tests (AGENTS.md invariant 8):
 * - `@posthumous/db` is replaced with an in-memory mock transaction driver that records transaction boundaries,
 *   database writes, `policy_epoch` bumps, idempotency rows and audit inserts without touching any live Neon branch.
 * - Speech provider HTTP calls use a named mock `fetchImpl` injected via `configureVoiceRuntimeForTests`.
 */

const WS = "00000000-0000-4000-8000-0000000000a1";
const SUBJECT = "00000000-0000-4000-8000-0000000000a2";
const OWNER_ACCOUNT = "00000000-0000-4000-8000-0000000000a3";
const VIEWER_ACCOUNT = "00000000-0000-4000-8000-0000000000a4";
const MEMBERSHIP_ID = "00000000-0000-4000-8000-0000000000b1";
const INVITATION_ID = "00000000-0000-4000-8000-0000000000b2";
const REPLICA_ID = "00000000-0000-4000-8000-0000000000b3";
const EXPORT_ID = "00000000-0000-4000-8000-0000000000b4";
const MOCK_FISH_KEY = "mock-fish-secret-for-unit-test-only";
const MOCK_FISH_FP = loadSpeechKeys("fish_audio", { FISH_AUDIO_API_KEY_1: MOCK_FISH_KEY })[0]!.fp;
const MOCK_PROVIDER_REF = `fish_audio:${MOCK_FISH_FP}:mock-voice-123`;

type MockIdemRow = {
  actor_id: string;
  route: string;
  key: string;
  request_sha256: string;
  status: number | null;
  response: Record<string, unknown> | null;
};

type MockState = {
  hasFreshStepUp: boolean;
  inTransaction: boolean;
  txCount: number;
  subjectLifecycle: string;
  subjectPolicyEpoch: number;
  deceasedAttestedAt: Date | null;
  replicaState: string;
  replicaProviderRef: string | null;
  rolesByAccount: Record<string, string[]>;
  writes: Array<{ table: string; op: string; patch: Record<string, unknown> }>;
  epochBumps: Array<{ subjectId: string; reason: string }>;
  auditEvents: Array<{ action: string; result: string; policyEpoch: unknown }>;
  idempotency: Map<string, MockIdemRow>;
};

let mockState: MockState;

function resetMockState(): void {
  mockState = {
    hasFreshStepUp: false,
    inTransaction: false,
    txCount: 0,
    subjectLifecycle: "ACTIVE_MEMORIAL",
    subjectPolicyEpoch: 5,
    deceasedAttestedAt: new Date("2025-01-01T00:00:00.000Z"),
    replicaState: "ACTIVE",
    replicaProviderRef: MOCK_PROVIDER_REF,
    rolesByAccount: {
      [OWNER_ACCOUNT]: ["OWNER", "SUBJECT"],
      [VIEWER_ACCOUNT]: ["VIEWER"],
    },
    writes: [],
    epochBumps: [],
    auditEvents: [],
    idempotency: new Map(),
  };
}

function replicaRow() {
  const now = new Date("2026-01-10T00:00:00.000Z");
  return {
    id: REPLICA_ID,
    subject_id: SUBJECT,
    workspace_id: WS,
    state: mockState.replicaState,
    display_name: "Fixture voice",
    language: "en",
    provider_id: "fish_audio",
    failure_code: null,
    quality: null,
    languages: ["en"],
    opaque_provider_ref: mockState.replicaProviderRef,
    consent_version: 1,
    fish_model: null,
    created_at: now,
    updated_at: now,
  };
}

function idemKeyOf(actorId: string, route: string, key: string): string {
  return `${actorId}:${route}:${key}`;
}

function createMockActorTx(accountId: string) {
  return {
    _raw: async (strings: TemplateStringsArray, values: unknown[]) => {
      const text = strings.join(" ");
      if (text.includes("insert into audit_events")) {
        mockState.auditEvents.push({
          action: String(values[2] ?? ""),
          result: String(values[5] ?? "OK"),
          policyEpoch: values[6] ?? null,
        });
        return { rows: [] };
      }
      if (text.includes("app.bump_policy_epoch")) {
        mockState.subjectPolicyEpoch += 1;
        mockState.epochBumps.push({
          subjectId: String(values[0] ?? ""),
          reason: String(values[1] ?? ""),
        });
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
              owner_account_id: OWNER_ACCOUNT,
              lifecycle_state: mockState.subjectLifecycle,
              frozen_from_state: null,
              deceased_attested_at: mockState.deceasedAttestedAt,
              display_name: "Fixture subject",
              locale: "en",
              active_snapshot_id: null,
              policy_epoch: mockState.subjectPolicyEpoch,
            };
          }
          if (table === "replicas") {
            return replicaRow();
          }
          if (table === "invitations") {
            return {
              id: INVITATION_ID,
              workspace_id: WS,
              subject_id: SUBJECT,
              role: "VIEWER",
              expires_at: new Date(Date.now() + 3_600_000),
            };
          }
          if (table === "memberships") {
            return {
              id: MEMBERSHIP_ID,
              workspace_id: WS,
              subject_id: SUBJECT,
              account_id: VIEWER_ACCOUNT,
              role: "VIEWER",
              status: "ACTIVE",
            };
          }
          return undefined;
        },
        executeTakeFirstOrThrow: async () => {
          if (table === "accounts") {
            return { adult_attested_at: new Date("2025-01-01T00:00:00.000Z") };
          }
          if (table === "idempotency_keys") {
            const actorFilter = filters.find(([col]) => col === "actor_id")?.[2];
            const routeFilter = filters.find(([col]) => col === "route")?.[2];
            const keyFilter = filters.find(([col]) => col === "key")?.[2];
            const found = mockState.idempotency.get(
              idemKeyOf(String(actorFilter), String(routeFilter), String(keyFilter)),
            );
            if (!found) throw new Error("idempotency row not found");
            return found;
          }
          if (table === "subjects") {
            return {
              id: SUBJECT,
              workspace_id: WS,
              policy_epoch: mockState.subjectPolicyEpoch,
            };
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
          return [];
        },
      };
      return chain;
    },
    insertInto(table: string) {
      let values: Record<string, unknown> = {};
      let conflictNoop = false;
      const chain: Record<string, unknown> = {
        values: (v: Record<string, unknown>) => {
          values = v;
          return chain;
        },
        onConflict: () => {
          conflictNoop = true;
          return chain;
        },
        returning: () => chain,
        returningAll: () => chain,
        executeTakeFirst: async () => {
          if (table === "idempotency_keys") {
            const k = idemKeyOf(String(values.actor_id), String(values.route), String(values.key));
            if (conflictNoop && mockState.idempotency.has(k)) return undefined;
            const row: MockIdemRow = {
              actor_id: String(values.actor_id),
              route: String(values.route),
              key: String(values.key),
              request_sha256: String(values.request_sha256),
              status: null,
              response: null,
            };
            mockState.idempotency.set(k, row);
            return row;
          }
          mockState.writes.push({ table, op: "insert", patch: values });
          return values;
        },
        execute: async () => {
          if (table !== "speech_usage") {
            mockState.writes.push({ table, op: "insert", patch: values });
          }
          return [];
        },
      };
      return chain;
    },
    updateTable(table: string) {
      let patch: Record<string, unknown> = {};
      const filters: Array<[string, string, unknown]> = [];
      const chain: Record<string, unknown> = {
        set: (values: Record<string, unknown>) => {
          patch = values;
          return chain;
        },
        where: (col: string, op: string, val: unknown) => {
          filters.push([col, op, val]);
          return chain;
        },
        returning: () => chain,
        returningAll: () => chain,
        executeTakeFirst: async () => {
          if (table === "replicas") {
            const expectedState = filters.find(([col]) => col === "state")?.[2];
            if (expectedState !== undefined && mockState.replicaState !== expectedState) return undefined;
            mockState.writes.push({ table, op: "update", patch });
            if (typeof patch.state === "string") mockState.replicaState = patch.state;
            if ("opaque_provider_ref" in patch) {
              mockState.replicaProviderRef = (patch.opaque_provider_ref as string | null) ?? null;
            }
            return replicaRow();
          }
          if (table === "invitations") {
            mockState.writes.push({ table, op: "update", patch });
            return {
              id: INVITATION_ID,
              subject_id: SUBJECT,
              role: "VIEWER",
              expires_at: new Date(Date.now() + 3_600_000),
            };
          }
          mockState.writes.push({ table, op: "update", patch });
          return patch;
        },
        execute: async () => {
          if (table === "idempotency_keys") {
            const actorFilter = filters.find(([col]) => col === "actor_id")?.[2];
            const routeFilter = filters.find(([col]) => col === "route")?.[2];
            const keyFilter = filters.find(([col]) => col === "key")?.[2];
            const existing = mockState.idempotency.get(
              idemKeyOf(String(actorFilter), String(routeFilter), String(keyFilter)),
            );
            if (existing) {
              existing.status = Number(patch.status ?? 200);
              existing.response = (patch.response as Record<string, unknown>) ?? null;
            }
            return [];
          }
          mockState.writes.push({ table, op: "update", patch });
          return [];
        },
      };
      return chain;
    },
  };
}

// Named mock: deleting a voice also lists that person's cached clips; these tests have none and no object store.
vi.mock("@posthumous/storage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@posthumous/storage")>()),
  listObjects: async () => [],
}));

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
    sql: mockSql,
    withActor: async (actor: { accountId: string }, fn: (tx: unknown) => Promise<unknown>) => {
      mockState.txCount += 1;
      mockState.inTransaction = true;
      try {
        return await fn(createMockActorTx(actor.accountId));
      } finally {
        mockState.inTransaction = false;
      }
    },
  };
});

const { stopTalk, removeFromMemorial } = await import("../../src/people");
const { createInvitation, createFamilyInvitation, revokeInvitation } = await import("../../src/invitations");
const {
  activateVoice,
  configureVoiceRuntimeForTests,
  deleteVoice,
  recordHeirAttestation,
  revokeHeirAttestation,
  suspendVoice,
} = await import("../../src/voice");
const { requestExport, issueExportDownload } = await import("../../src/exports");
const { attestDeath, openPosthumousMemorial } = await import("../../src/posthumous");

beforeEach(() => {
  resetMockState();
  configureVoiceRuntimeForTests({});
});

afterEach(() => {
  configureVoiceRuntimeForTests({});
});

describe("Wave 6A: privileged mutations require a fresh email step-up grant", () => {
  const actor = { accountId: OWNER_ACCOUNT, traceId: "trace-wave6a" };
  const futureExpiry = new Date(Date.now() + 3_600_000).toISOString();

  it("refuses people.stopTalk with step_up_required and writes nothing", async () => {
    await expect(stopTalk(actor, { subjectId: SUBJECT, membershipId: MEMBERSHIP_ID })).rejects.toMatchObject({
      code: "step_up_required",
      message: "step_up_required",
    });
    expect(mockState.writes).toHaveLength(0);
  });

  it("refuses people.removeFromMemorial with step_up_required and writes nothing", async () => {
    await expect(removeFromMemorial(actor, { subjectId: SUBJECT, membershipId: MEMBERSHIP_ID })).rejects.toMatchObject({
      code: "step_up_required",
      message: "step_up_required",
    });
    expect(mockState.writes).toHaveLength(0);
  });

  it("refuses invitations.createInvitation with step_up_required and writes nothing", async () => {
    await expect(
      createInvitation(actor, { subjectId: SUBJECT, role: "VIEWER", expiresAt: futureExpiry }),
    ).rejects.toMatchObject({
      code: "step_up_required",
      message: "step_up_required",
    });
    expect(mockState.writes).toHaveLength(0);
  });

  it("refuses invitations.createFamilyInvitation with step_up_required and writes nothing", async () => {
    await expect(
      createFamilyInvitation(actor, { subjectId: SUBJECT, allowTalk: true, expiresAt: futureExpiry }),
    ).rejects.toMatchObject({
      code: "step_up_required",
      message: "step_up_required",
    });
    expect(mockState.writes).toHaveLength(0);
  });

  it("refuses voice.recordHeirAttestation with step_up_required and writes nothing", async () => {
    await expect(
      recordHeirAttestation(actor, {
        subjectId: SUBJECT,
        relationship: "child",
        statementVersion: "heir-attestation-2026-12",
        confirmed: true,
      }),
    ).rejects.toMatchObject({
      code: "step_up_required",
      message: "step_up_required",
    });
    expect(mockState.writes).toHaveLength(0);
  });

  it("refuses voice.revokeHeirAttestation with step_up_required and writes nothing", async () => {
    await expect(
      revokeHeirAttestation(actor, { subjectId: SUBJECT, reason: "other_heir_objects" }),
    ).rejects.toMatchObject({
      code: "step_up_required",
      message: "step_up_required",
    });
    expect(mockState.writes).toHaveLength(0);
  });

  it("refuses voice.activateVoice with step_up_required before any Fish model probe or DB write", async () => {
    const mockProbe = vi.fn();
    const mockFetch = vi.fn();
    configureVoiceRuntimeForTests({
      state: new MemoryKeyStateStore(),
      env: { FISH_AUDIO_API_KEY_1: MOCK_FISH_KEY },
      fishModelProbe: mockProbe,
      fetchImpl: mockFetch,
    });
    mockState.replicaState = "APPROVED";

    await expect(activateVoice(actor, { replicaId: REPLICA_ID })).rejects.toMatchObject({
      code: "step_up_required",
      message: "step_up_required",
    });
    expect(mockProbe).not.toHaveBeenCalled();
    expect(mockFetch).not.toHaveBeenCalled();
    expect(mockState.writes).toHaveLength(0);
  });

  it("refuses voice.deleteVoice with step_up_required before any provider delete or DB write", async () => {
    const mockFetch = vi.fn();
    configureVoiceRuntimeForTests({
      state: new MemoryKeyStateStore(),
      env: { FISH_AUDIO_API_KEY_1: MOCK_FISH_KEY },
      fetchImpl: mockFetch,
    });

    await expect(deleteVoice(actor, { replicaId: REPLICA_ID })).rejects.toMatchObject({
      code: "step_up_required",
      message: "step_up_required",
    });
    expect(mockFetch).not.toHaveBeenCalled();
    expect(mockState.writes).toHaveLength(0);
    expect(mockState.epochBumps).toHaveLength(0);
  });

  it("refuses exports.requestExport with step_up_required and writes nothing", async () => {
    await expect(requestExport(actor, SUBJECT)).rejects.toMatchObject({
      code: "step_up_required",
      message: "step_up_required",
    });
    expect(mockState.writes).toHaveLength(0);
  });

  it("refuses exports.issueExportDownload with step_up_required and writes nothing", async () => {
    await expect(issueExportDownload(actor, SUBJECT, EXPORT_ID)).rejects.toMatchObject({
      code: "step_up_required",
      message: "step_up_required",
    });
    expect(mockState.writes).toHaveLength(0);
  });

  it("starts a memorial without step-up: attestDeath and openPosthumousMemorial never ask for a code", async () => {
    mockState.subjectLifecycle = "DRAFT";
    mockState.deceasedAttestedAt = null;
    const attest = await attestDeath(actor, { subjectId: SUBJECT }).catch((err: unknown) => err);
    expect(attest).not.toMatchObject({ code: "step_up_required" });
    mockState.subjectLifecycle = "DRAFT";
    const opened = await openPosthumousMemorial(actor, {
      subjectId: SUBJECT,
      termsVersion: "posthumous-terms-2026-12",
      includeVoice: true,
    }).catch((err: unknown) => err);
    expect(opened).not.toMatchObject({ code: "step_up_required" });
  });

  it("keeps defensive kill switches (revokeInvitation and suspendVoice) immediate without step-up", async () => {
    const revoked = await revokeInvitation(actor, { invitationId: INVITATION_ID, subjectId: SUBJECT });
    expect(revoked.id).toBe(INVITATION_ID);

    const suspended = await suspendVoice(actor, { replicaId: REPLICA_ID });
    expect(suspended.state).toBe("SUSPENDED");
  });
});

describe("Wave 6A: deleteVoice runs through runMutation without holding a Postgres transaction across provider HTTP", () => {
  const actor = { accountId: OWNER_ACCOUNT, traceId: "trace-delete-voice" };

  it("enforces step-up, bumps policy_epoch, audits, closes tx before provider delete, and marks DELETED", async () => {
    mockState.hasFreshStepUp = true;
    mockState.replicaState = "ACTIVE";
    const providerCalls: Array<{ url: string; method: string; inTxDuringHttp: boolean }> = [];

    const mockFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      providerCalls.push({
        url: String(input),
        method: init?.method ?? "GET",
        inTxDuringHttp: mockState.inTransaction,
      });
      return new Response(null, { status: 204 });
    });

    configureVoiceRuntimeForTests({
      state: new MemoryKeyStateStore(),
      env: { FISH_AUDIO_API_KEY_1: MOCK_FISH_KEY },
      fetchImpl: mockFetch,
    });

    const result = await deleteVoice(actor, { replicaId: REPLICA_ID }, { idempotencyKey: "del-voice-1" });

    expect(result.state).toBe("DELETED");
    expect(result.id).toBe(REPLICA_ID);
    expect("workspaceId" in result).toBe(false);
    expect("policyEpoch" in result).toBe(false);

    // State transitions: ACTIVE -> SUSPENDED -> DELETING (Tx 1), then DELETING -> DELETED (Tx 2).
    expect(mockState.writes.filter((w) => w.table === "replicas").map((w) => w.patch.state)).toEqual([
      "SUSPENDED",
      "DELETING",
      "DELETED",
    ]);
    expect(mockState.replicaProviderRef).toBeNull();

    // Policy epoch bumped in the staging transaction and recorded on the audit event.
    expect(mockState.epochBumps).toEqual([{ subjectId: SUBJECT, reason: "voice.replica_delete" }]);
    expect(mockState.auditEvents).toContainEqual({
      action: "voice.replica_delete",
      result: "OK",
      policyEpoch: 6,
    });

    // External provider delete ran once and NEVER inside an open Postgres transaction.
    expect(providerCalls).toHaveLength(1);
    expect(providerCalls[0]).toMatchObject({
      method: "DELETE",
      inTxDuringHttp: false,
    });
    expect(providerCalls[0]!.url).toContain("mock-voice-123");

    // Stored idempotency payload must never retain internal workspaceId or provider references.
    const storedIdem = mockState.idempotency.get(idemKeyOf(OWNER_ACCOUNT, "voice.delete", "del-voice-1"));
    expect(storedIdem?.response).toBeDefined();
    expect(JSON.stringify(storedIdem?.response)).not.toContain(MOCK_PROVIDER_REF);
    expect("workspaceId" in (storedIdem?.response ?? {})).toBe(false);
  });

  it("commits DELETING and policy_epoch on provider outage, and completes DELETED on idempotent retry", async () => {
    mockState.hasFreshStepUp = true;
    mockState.replicaState = "APPROVED";
    let attempts = 0;

    const mockFetch = vi.fn(async () => {
      attempts += 1;
      if (attempts === 1) return new Response("upstream error", { status: 500 });
      return new Response(null, { status: 204 });
    });

    configureVoiceRuntimeForTests({
      state: new MemoryKeyStateStore(),
      env: { FISH_AUDIO_API_KEY_1: MOCK_FISH_KEY },
      fetchImpl: mockFetch,
    });

    await expect(deleteVoice(actor, { replicaId: REPLICA_ID }, { idempotencyKey: "del-retry-1" })).rejects.toBeInstanceOf(
      ServiceError,
    );
    expect(mockState.replicaState).toBe("DELETING");
    expect(mockState.epochBumps).toHaveLength(1);

    // Retry with the same idempotency key after key cooldown elapses completes provider removal and marks DELETED.
    configureVoiceRuntimeForTests({
      state: new MemoryKeyStateStore(),
      env: { FISH_AUDIO_API_KEY_1: MOCK_FISH_KEY },
      fetchImpl: mockFetch,
    });
    const retried = await deleteVoice(actor, { replicaId: REPLICA_ID }, { idempotencyKey: "del-retry-1" });
    expect(retried.state).toBe("DELETED");
    expect(attempts).toBe(2);
    expect(mockState.replicaState).toBe("DELETED");
    expect(mockState.replicaProviderRef).toBeNull();
  });

  it("blocks replaying a stored deleteVoice idempotency key once step-up has expired", async () => {
    mockState.hasFreshStepUp = true;
    mockState.replicaState = "DELETED";
    mockState.replicaProviderRef = null;

    const first = await deleteVoice(actor, { replicaId: REPLICA_ID }, { idempotencyKey: "del-stale-1" });
    expect(first.state).toBe("DELETED");

    // Once the step-up window expires, even an idempotent replay must be rejected.
    mockState.hasFreshStepUp = false;
    await expect(
      deleteVoice(actor, { replicaId: REPLICA_ID }, { idempotencyKey: "del-stale-1" }),
    ).rejects.toMatchObject({
      code: "step_up_required",
      message: "step_up_required",
    });
  });

  it("refuses deleting a replica that is still building and skips provider calls", async () => {
    mockState.hasFreshStepUp = true;
    mockState.replicaState = "VALIDATING";
    const mockFetch = vi.fn();
    configureVoiceRuntimeForTests({
      state: new MemoryKeyStateStore(),
      env: { FISH_AUDIO_API_KEY_1: MOCK_FISH_KEY },
      fetchImpl: mockFetch,
    });

    await expect(deleteVoice(actor, { replicaId: REPLICA_ID })).rejects.toMatchObject({
      code: "conflict",
      message: "voice_build_in_progress",
    });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("refuses a viewer lacking ABAC suspend_replica authority and skips provider calls", async () => {
    mockState.hasFreshStepUp = true;
    mockState.replicaState = "ACTIVE";
    const mockFetch = vi.fn();
    configureVoiceRuntimeForTests({
      state: new MemoryKeyStateStore(),
      env: { FISH_AUDIO_API_KEY_1: MOCK_FISH_KEY },
      fetchImpl: mockFetch,
    });

    await expect(deleteVoice({ accountId: VIEWER_ACCOUNT }, { replicaId: REPLICA_ID })).rejects.toMatchObject({
      code: "forbidden",
    });
    expect(mockFetch).not.toHaveBeenCalled();
    expect(mockState.replicaState).toBe("ACTIVE");
  });
});
