import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryKeyStateStore, encodeWav, measureLoudness, parseWav } from "@posthumous/voice";
import { checkPlaybackToken, signCutToken } from "../../src/voice-token";

/**
 * Named mocks for Wave 16A security, durability & invariant unit tests (AGENTS.md Invariant 8).
 * Real production code runs for `buildAbacBundle`, `requireAbac`, `buildSubjectExportArchive`,
 * `removeFromMemorial`, `stopTalk`, `revokeInvitation`, `deleteVoiceSample`, `recordDecision`,
 * `openCase`, `recordConsentEvent`, `revokeMembership`, `transitionSubject`, `getVoiceCutPlayback`,
 * `readVoiceCutAudio`, `acceptVoiceCut`, `previewVoice`, `recordPreviewEnded`, and `configureVoiceRuntimeForTests`.
 */

const WS = "00000000-0000-4000-8000-0000000016a1";
const SUBJECT_A = "00000000-0000-4000-8000-0000000016a2";
const SUBJECT_B = "00000000-0000-4000-8000-0000000016a3";
const OWNER_ACCOUNT = "00000000-0000-4000-8000-0000000016a4";
const OPERATOR_ACCOUNT = "00000000-0000-4000-8000-0000000016a5";
const VIEWER_ACCOUNT = "00000000-0000-4000-8000-0000000016a6";
const MEMBERSHIP_A = "00000000-0000-4000-8000-0000000016b1";
const AUDIENCE_A = "00000000-0000-4000-8000-0000000016b2";
const AUDIENCE_B = "00000000-0000-4000-8000-0000000016b3";
const INVITATION_ID = "00000000-0000-4000-8000-0000000016b4";
const SAMPLE_ID = "00000000-0000-4000-8000-0000000016b5";
const REPLICA_ID = "00000000-0000-4000-8000-0000000016b6";
const CASE_ID = "00000000-0000-4000-8000-0000000016b7";
const EXPORT_ID = "00000000-0000-4000-8000-0000000016b8";
const SESSION_FP = "a".repeat(64);

type AudienceMemberRow = {
  workspace_id: string;
  audience_id: string;
  account_id: string;
  revoked_at: Date | null;
};

type AuditRecord = {
  workspaceId: string | null;
  actorId: string;
  action: string;
  targetType: string;
  targetId: string | null;
  result: string;
  policyEpoch: number | null;
};

type MockStorageCall = {
  op: "put" | "delete" | "read";
  key: string;
  bucket?: string;
  inTx: boolean;
};

type MockState = {
  inTx: boolean;
  subjectLifecycle: string;
  subjectPolicyEpoch: number;
  exportLockEpoch: number;
  hasFreshStepUp: boolean;
  stepUpSessionFp: string | null;
  rolesByAccount: Record<string, string[]>;
  audiences: Array<{ id: string; workspace_id: string; subject_id: string }>;
  audienceMembers: AudienceMemberRow[];
  exportRow: {
    id: string;
    state: string;
    bucket: string | null;
    object_key: string | null;
    failure_code: string | null;
    policy_epoch: number;
    build_started_at: string;
    scope_manifest: Record<string, unknown>;
  };
  exportUpdateHistory: Array<Record<string, unknown>>;
  authorityCase: {
    id: string;
    workspace_id: string;
    subject_id: string;
    type: string;
    status: string;
    requester_id: string;
    required_approvals: number;
    reviewer_decisions: Array<{ reviewer_id: string; decision: string }>;
  };
  authorityCaseLockedForUpdate: boolean;
  sampleObjectKey: string;
  sampleStatus: string;
  replicaState: string;
  replicaCutKey: string;
  replicaProviderRef: string;
  epochBumps: Array<{ subjectId: string; reason: string }>;
  auditEvents: AuditRecord[];
  storageCalls: MockStorageCall[];
  deleteShouldFail: boolean;
  heirAttestations: Array<{ id: string; attested_by: string; revoked_at: Date | null }>;
  cachedClipKeys: string[];
  readBytesResult: Uint8Array;
};

let state: MockState;

function resetState(): void {
  state = {
    inTx: false,
    subjectLifecycle: "ACTIVE_MEMORIAL",
    subjectPolicyEpoch: 5,
    exportLockEpoch: 5,
    hasFreshStepUp: true,
    stepUpSessionFp: null,
    rolesByAccount: {
      [OWNER_ACCOUNT]: ["OWNER", "SUBJECT"],
      [OPERATOR_ACCOUNT]: ["TRUST_OPERATOR"],
      [VIEWER_ACCOUNT]: ["VIEWER"],
    },
    audiences: [
      { id: AUDIENCE_A, workspace_id: WS, subject_id: SUBJECT_A },
      { id: AUDIENCE_B, workspace_id: WS, subject_id: SUBJECT_B },
    ],
    audienceMembers: [
      { workspace_id: WS, audience_id: AUDIENCE_A, account_id: VIEWER_ACCOUNT, revoked_at: null },
      { workspace_id: WS, audience_id: AUDIENCE_B, account_id: VIEWER_ACCOUNT, revoked_at: null },
    ],
    exportRow: {
      id: EXPORT_ID,
      state: "BUILDING",
      bucket: null,
      object_key: null,
      failure_code: null,
      policy_epoch: 5,
      build_started_at: "2026-12-06T00:00:00.000Z",
      scope_manifest: { scope: { includeOriginals: false }, authority: "subject" },
    },
    exportUpdateHistory: [],
    authorityCase: {
      id: CASE_ID,
      workspace_id: WS,
      subject_id: SUBJECT_A,
      type: "ACTIVATION",
      status: "OPEN",
      requester_id: OWNER_ACCOUNT,
      required_approvals: 2,
      reviewer_decisions: [],
    },
    authorityCaseLockedForUpdate: false,
    sampleObjectKey: `ws/${WS}/voice/${SUBJECT_A}/samples/${SAMPLE_ID}.wav`,
    sampleStatus: "ACCEPTED",
    replicaState: "APPROVED",
    replicaCutKey: `ws/${WS}/voice/${SUBJECT_A}/cuts/${REPLICA_ID}.wav`,
    replicaProviderRef: "fish_audio:0123456789ab:model-voice-1",
    epochBumps: [],
    auditEvents: [],
    storageCalls: [],
    deleteShouldFail: false,
    heirAttestations: [],
    cachedClipKeys: [],
    readBytesResult: new Uint8Array([82, 73, 70, 70, 1, 2, 3, 4]),
  };
}

function makeSubqueryBuilder() {
  return {
    selectFrom(table: string) {
      const filters: Array<[string, string, unknown]> = [];
      const chain = {
        select: () => chain,
        where: (col: string, op: string, val: unknown) => {
          filters.push([col, op, val]);
          return chain;
        },
        _resolveIds: (): string[] => {
          if (table === "audiences") {
            return state.audiences
              .filter((aud) =>
                filters.every(([col, op, val]) => {
                  if (op !== "=") return true;
                  return (aud as Record<string, unknown>)[col] === val;
                }),
              )
              .map((aud) => aud.id);
          }
          return [];
        },
      };
      return chain;
    },
  };
}

function createMockTx(accountId: string | null) {
  return {
    _raw: async (strings: TemplateStringsArray, values: unknown[]) => {
      const text = strings.join(" ");
      if (text.includes("insert into audit_events")) {
        const hasReason = text.includes("reason_code");
        state.auditEvents.push({
          workspaceId: (values[0] as string | null) ?? null,
          actorId: String(values[1] ?? ""),
          action: String(values[2] ?? ""),
          targetType: String(values[3] ?? ""),
          targetId: (values[4] as string | null) ?? null,
          result: String(values[5] ?? "OK"),
          policyEpoch: hasReason ? ((values[7] as number | null) ?? null) : ((values[6] as number | null) ?? null),
        });
        return { rows: [] };
      }
      if (text.includes("app.bump_policy_epoch")) {
        state.subjectPolicyEpoch += 1;
        state.epochBumps.push({ subjectId: String(values[0] ?? ""), reason: String(values[1] ?? "") });
        return { rows: [{ epoch: state.subjectPolicyEpoch }] };
      }
      if (text.includes("app.lock_subject_epoch")) {
        return { rows: [{ epoch: state.exportLockEpoch }] };
      }
      return { rows: [] };
    },
    selectFrom(table: string) {
      const filters: Array<[string, string, unknown]> = [];
      let locked = false;
      const chain: Record<string, unknown> = {
        select: () => chain,
        selectAll: () => chain,
        leftJoin: () => chain,
        where: (col: string, op: string, val: unknown) => {
          filters.push([col, op, val]);
          return chain;
        },
        orderBy: () => chain,
        limit: () => chain,
        forUpdate: () => {
          locked = true;
          return chain;
        },
        executeTakeFirst: async () => {
          if (table === "step_up_grants") {
            if (!state.hasFreshStepUp) return undefined;
            const fpFilter = filters.find(([col]) => col === "session_fingerprint");
            if (fpFilter) {
              const [, op, val] = fpFilter;
              if (op === "=" && state.stepUpSessionFp !== val) return undefined;
              if (op === "is" && val === null && state.stepUpSessionFp !== null) return undefined;
            }
            return { expires_at: new Date(Date.now() + 60_000) };
          }
          if (table === "subjects") {
            return {
              id: SUBJECT_A,
              workspace_id: WS,
              owner_account_id: OWNER_ACCOUNT,
              lifecycle_state: state.subjectLifecycle,
              frozen_from_state: null,
              deceased_attested_at: new Date("2025-01-01T00:00:00.000Z"),
              display_name: "Fixture Subject",
              locale: "en",
              active_snapshot_id: null,
              policy_epoch: state.subjectPolicyEpoch,
            };
          }
          if (table === "memberships") {
            return {
              id: MEMBERSHIP_A,
              workspace_id: WS,
              subject_id: SUBJECT_A,
              account_id: VIEWER_ACCOUNT,
              role: "VIEWER",
              status: "ACTIVE",
            };
          }
          if (table === "invitations") {
            return {
              id: INVITATION_ID,
              workspace_id: WS,
              subject_id: SUBJECT_A,
              role: "VIEWER",
              expires_at: new Date(Date.now() + 3_600_000),
            };
          }
          if (table === "voice_samples") {
            return {
              id: SAMPLE_ID,
              workspace_id: WS,
              subject_id: SUBJECT_A,
              status: state.sampleStatus,
              object_key: state.sampleObjectKey,
            };
          }
          if (table === "replicas") {
            return {
              id: REPLICA_ID,
              subject_id: SUBJECT_A,
              workspace_id: WS,
              state: state.replicaState,
              display_name: "Voice",
              language: "en",
              provider_id: "fish_audio",
              failure_code: null,
              quality: {
                lang: "en",
                pass: true,
                roundTripPass: true,
                meanTokenErrorRate: 0.01,
                meanToneErrorRate: null,
                bandLimited: false,
                speakerSimilarity: 0.9,
                speakerCriterion: "pass",
                speakerFloor: 0.7,
                speakerWindowCount: 2,
                flags: [],
                spokenLanguages: ["en"],
                probes: [],
                evaluatedAt: "2026-12-06T00:00:00.000Z",
                cut: {
                  verification: "verified",
                  spans: [],
                  totalMs: 60_000,
                  sha256: "b".repeat(64),
                  objectKey: state.replicaCutKey,
                  heldOutMs: 12_000,
                  acceptedBy: null,
                  acceptedAt: null,
                },
                playedLines: [],
              },
              languages: ["en"],
              opaque_provider_ref: state.replicaProviderRef,
              consent_version: 1,
              fish_model: null,
              created_at: new Date("2026-12-06T00:00:00.000Z"),
              updated_at: new Date("2026-12-06T00:00:00.000Z"),
            };
          }
          if (table === "authority_cases") {
            if (locked) state.authorityCaseLockedForUpdate = true;
            return { ...state.authorityCase };
          }
          if (table === "consent_state") {
            return { state: "ACTIVE", expires_at: null };
          }
          return undefined;
        },
        executeTakeFirstOrThrow: async () => {
          if (table === "accounts") {
            return { adult_attested_at: new Date("2025-01-01T00:00:00.000Z") };
          }
          if (table === "subjects") {
            return {
              id: SUBJECT_A,
              workspace_id: WS,
              display_name: "Fixture Subject",
              lifecycle_state: state.subjectLifecycle,
              policy_epoch: state.subjectPolicyEpoch,
            };
          }
          if (table === "exports") {
            return {
              state: state.exportRow.state,
              scope_manifest: state.exportRow.scope_manifest,
              build_started_at: state.exportRow.build_started_at,
              policy_epoch: state.exportRow.policy_epoch,
              byte_size: null,
              sha256: null,
              failure_code: state.exportRow.failure_code,
            };
          }
          if (table === "authority_cases") {
            if (locked) state.authorityCaseLockedForUpdate = true;
            return { ...state.authorityCase };
          }
          throw new Error(`Unexpected executeTakeFirstOrThrow on ${table}`);
        },
        execute: async () => {
          if (table === "memberships" && accountId) {
            return (state.rolesByAccount[accountId] ?? []).map((role) => ({ role, subject_id: SUBJECT_A }));
          }
          if (table === "voice_heir_attestations") {
            return state.heirAttestations.map((row) => ({ ...row }));
          }
          if (table === "consent_state") {
            return [
              { purpose: "export", state: "ACTIVE" },
              { purpose: "voice_replica", state: "ACTIVE" },
              { purpose: "archive", state: "ACTIVE" },
            ];
          }
          return [];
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
        returningAll: () => chain,
        executeTakeFirstOrThrow: async () => {
          if (table === "authority_cases") {
            return { ...state.authorityCase, ...values };
          }
          if (table === "consent_events") {
            return { id: "00000000-0000-4000-8000-0000000016c1", ...values };
          }
          return values;
        },
        execute: async () => [],
      };
      return chain;
    },
    updateTable(table: string) {
      let patch: Record<string, unknown> = {};
      const filters: Array<[string, string, unknown]> = [];
      const chain: Record<string, unknown> = {
        set: (v: Record<string, unknown>) => {
          patch = v;
          return chain;
        },
        where: (col: string, op: string, val: unknown) => {
          filters.push([col, op, val]);
          return chain;
        },
        returning: () => chain,
        returningAll: () => chain,
        executeTakeFirst: async () => {
          if (table === "invitations") {
            return {
              id: INVITATION_ID,
              workspace_id: WS,
              subject_id: SUBJECT_A,
              role: "VIEWER",
              expires_at: new Date(Date.now() + 3_600_000),
            };
          }
          if (table === "memberships") {
            return {
              id: MEMBERSHIP_A,
              workspace_id: WS,
              subject_id: SUBJECT_A,
              account_id: VIEWER_ACCOUNT,
              role: "VIEWER",
              status: "REVOKED",
            };
          }
          if (table === "subjects") {
            return {
              id: SUBJECT_A,
              workspace_id: WS,
              owner_account_id: OWNER_ACCOUNT,
              lifecycle_state: String(patch.lifecycle_state ?? state.subjectLifecycle),
              frozen_from_state: null,
              display_name: "Fixture Subject",
              locale: "en",
              active_snapshot_id: null,
              policy_epoch: state.subjectPolicyEpoch,
            };
          }
          if (table === "exports") {
            state.exportUpdateHistory.push({ ...patch });
            if (typeof patch.state === "string") state.exportRow.state = patch.state;
            if ("bucket" in patch) state.exportRow.bucket = (patch.bucket as string | null) ?? null;
            if ("object_key" in patch) state.exportRow.object_key = (patch.object_key as string | null) ?? null;
            if ("failure_code" in patch) state.exportRow.failure_code = (patch.failure_code as string | null) ?? null;
            return { numUpdatedRows: 1n };
          }
          return patch;
        },
        executeTakeFirstOrThrow: async () => {
          if (table === "authority_cases") {
            const rawDecisions = (patch.reviewer_decisions as { values?: unknown[] } | undefined)?.values?.[0];
            const parsedDecisions = typeof rawDecisions === "string" ? JSON.parse(rawDecisions) : state.authorityCase.reviewer_decisions;
            state.authorityCase = {
              ...state.authorityCase,
              status: String(patch.status ?? state.authorityCase.status),
              reviewer_decisions: parsedDecisions,
            };
            return { ...state.authorityCase };
          }
          if (table === "replicas") {
            const stamp = new Date("2026-12-06T00:00:00.000Z");
            return {
              id: REPLICA_ID, subject_id: SUBJECT_A, workspace_id: WS, state: state.replicaState, display_name: "Voice",
              language: "en", languages: ["en"], provider_id: "fish_audio", failure_code: null, consent_version: 1,
              fish_model: null, opaque_provider_ref: state.replicaProviderRef, created_at: stamp, updated_at: stamp,
              quality: patch.quality,
            };
          }
          return patch;
        },
        execute: async () => {
          if (table === "audience_members") {
            const audienceInFilter = filters.find(([col, op]) => col === "audience_id" && op === "in");
            let allowedAudienceIds: Set<string> | null = null;
            if (audienceInFilter) {
              const val = audienceInFilter[2];
              if (typeof val === "function") {
                const sub = (val as (eb: ReturnType<typeof makeSubqueryBuilder>) => { _resolveIds: () => string[] })(makeSubqueryBuilder());
                allowedAudienceIds = new Set(sub._resolveIds());
              } else if (Array.isArray(val)) {
                allowedAudienceIds = new Set(val.map(String));
              }
            }
            for (const row of state.audienceMembers) {
              const acctFilter = filters.find(([col]) => col === "account_id")?.[2];
              const wsFilter = filters.find(([col]) => col === "workspace_id")?.[2];
              if (acctFilter && row.account_id !== acctFilter) continue;
              if (wsFilter && row.workspace_id !== wsFilter) continue;
              if (row.revoked_at !== null) continue;
              if (allowedAudienceIds && !allowedAudienceIds.has(row.audience_id)) continue;
              row.revoked_at = (patch.revoked_at as Date) ?? new Date();
            }
          }
          if (table === "exports") {
            state.exportUpdateHistory.push({ ...patch });
            if (typeof patch.state === "string") state.exportRow.state = patch.state;
            if ("bucket" in patch) state.exportRow.bucket = (patch.bucket as string | null) ?? null;
            if ("object_key" in patch) state.exportRow.object_key = (patch.object_key as string | null) ?? null;
            if ("failure_code" in patch) state.exportRow.failure_code = (patch.failure_code as string | null) ?? null;
          }
          if (table === "voice_samples") {
            if (typeof patch.status === "string") state.sampleStatus = patch.status;
          }
          return [];
        },
      };
      return chain;
    },
  };
}

vi.mock("@posthumous/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@posthumous/db")>();
  const mockSql = (strings: TemplateStringsArray, ...values: unknown[]) => {
    const expr = {
      strings,
      values,
      as: () => expr,
      execute: async (tx: { _raw: (s: TemplateStringsArray, v: unknown[]) => Promise<{ rows: unknown[] }> }) =>
        tx._raw(strings, values),
    };
    return expr;
  };
  return {
    ...actual,
    hasStepUpSessionColumns: async () => true,
    hasSubjectConsentStatesFn: async () => false,
    sql: mockSql,
    withActor: async (actor: { accountId: string }, fn: (tx: unknown) => Promise<unknown>) => {
      state.inTx = true;
      try {
        return await fn(createMockTx(actor.accountId));
      } finally {
        state.inTx = false;
      }
    },
    withJob: async (_scope: unknown, fn: (tx: unknown) => Promise<unknown>) => {
      state.inTx = true;
      try {
        return await fn(createMockTx(null));
      } finally {
        state.inTx = false;
      }
    },
  };
});

vi.mock("@posthumous/storage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@posthumous/storage")>();
  return {
    ...actual,
    bucketName: () => "posthumous-test-bucket",
    putObjectBytes: async (input: { key: string; bucket?: string }) => {
      state.storageCalls.push({ op: "put", key: input.key, bucket: input.bucket, inTx: state.inTx });
      return { bucket: input.bucket ?? "posthumous-test-bucket", key: input.key, bytes: 128 };
    },
    readObjectBytes: async (input: { key: string; bucket?: string }) => {
      state.storageCalls.push({ op: "read", key: input.key, bucket: input.bucket, inTx: state.inTx });
      return state.readBytesResult;
    },
    listObjects: async (input?: { prefix?: string }) =>
      state.cachedClipKeys.filter((key) => key.startsWith(input?.prefix ?? "")).map((key) => ({ key, sizeBytes: 1 })),
    deleteObjectWithReceipt: async (input: { key: string; bucket?: string }) => {
      state.storageCalls.push({ op: "delete", key: input.key, bucket: input.bucket, inTx: state.inTx });
      if (state.deleteShouldFail) throw new Error("transient_s3_delete_error");
      return { bucket: input.bucket ?? "posthumous-test-bucket", key: input.key, bytes: 128, deletedAt: new Date().toISOString() };
    },
  };
});

const { buildAbacBundle, requireAbac } = await import("../../src/abac-context");
const { buildSubjectExportArchive } = await import("../../src/export-build");
const { removeFromMemorial, stopTalk } = await import("../../src/people");
const { revokeInvitation } = await import("../../src/invitations");
const { openCase, recordDecision } = await import("../../src/authority-cases");
const { recordConsentEvent } = await import("../../src/consent");
const { revokeMembership } = await import("../../src/memberships");
const { transitionSubject } = await import("../../src/subjects");
const {
  acceptVoiceCut,
  configureVoiceRuntimeForTests,
  deleteVoiceSample,
  getVoiceCutPlayback,
  previewVoice,
  readVoiceCutAudio,
  recordPreviewEnded,
  revokeHeirAttestation,
} = await import("../../src/voice");

beforeEach(() => {
  vi.unstubAllEnvs();
  resetState();
  configureVoiceRuntimeForTests({});
});

afterEach(() => {
  vi.unstubAllEnvs();
  configureVoiceRuntimeForTests({});
});

describe("Wave 16A P0-3: TRUST_OPERATOR MFA derivation (no circular role bypass)", () => {
  it("denies TRUST_OPERATOR without verified MFA or fresh step_up_grants row with mfa_required", async () => {
    state.hasFreshStepUp = false;
    const tx = createMockTx(OPERATOR_ACCOUNT);
    const bundle = await buildAbacBundle(tx as never, OPERATOR_ACCOUNT, SUBJECT_A);
    expect(bundle?.actor.mfa).toBe(false);

    await expect(
      requireAbac(tx as never, OPERATOR_ACCOUNT, SUBJECT_A, "freeze", {
        action: "subject.lifecycle",
        targetType: "subject",
        targetId: SUBJECT_A,
      }),
    ).rejects.toMatchObject({ code: "forbidden", message: "mfa_required" });
  });

  it("allows TRUST_OPERATOR when a fresh session-matched step_up_grants row exists", async () => {
    state.hasFreshStepUp = true;
    state.stepUpSessionFp = SESSION_FP;
    const tx = createMockTx(OPERATOR_ACCOUNT);

    // Wrong session fingerprint fails closed with mfa_required.
    await expect(
      requireAbac(tx as never, OPERATOR_ACCOUNT, SUBJECT_A, "freeze", {
        action: "subject.lifecycle",
        targetType: "subject",
        targetId: SUBJECT_A,
        sessionFingerprint: "b".repeat(64),
      }),
    ).rejects.toMatchObject({ code: "forbidden", message: "mfa_required" });

    // Matching session fingerprint satisfies MFA.
    const ok = await requireAbac(tx as never, OPERATOR_ACCOUNT, SUBJECT_A, "freeze", {
      action: "subject.lifecycle",
      targetType: "subject",
      targetId: SUBJECT_A,
      sessionFingerprint: SESSION_FP,
    });
    expect(ok.workspaceId).toBe(WS);
  });
});

describe("Wave 16A P0-4: export-build persists object pointer before upload and cleans up on stale epoch", () => {
  it("persists (bucket, object_key) on BUILDING before putObjectBytes and deletes S3 object on export_stale", async () => {
    // Simulate policy_epoch moving during archive build so READY commit fails with export_stale.
    state.exportLockEpoch = 6;
    const outcome = await buildSubjectExportArchive({
      workspaceId: WS,
      subjectId: SUBJECT_A,
      exportId: EXPORT_ID,
    });

    expect(outcome).toEqual({ status: "FAILED", failureCode: "export_stale" });
    // First exports update persisted bucket + object_key BEFORE putObjectBytes ran.
    expect(state.exportUpdateHistory[0]).toMatchObject({
      bucket: "posthumous-test-bucket",
      object_key: expect.stringContaining(EXPORT_ID),
    });
    expect(state.storageCalls.map((c) => c.op)).toEqual(["put", "delete"]);
    expect(state.storageCalls[1]?.key).toBe(state.storageCalls[0]?.key);
    expect(state.storageCalls[1]?.inTx).toBe(false);
    // After successful cleanup delete, FAILED row clears object pointers.
    expect(state.exportRow.state).toBe("FAILED");
    expect(state.exportRow.failure_code).toBe("export_stale");
    expect(state.exportRow.object_key).toBeNull();
    expect(state.exportRow.bucket).toBeNull();
  });

  it("never throws when S3 cleanup fails on export_stale and keeps (bucket, object_key) for orphan sweep", async () => {
    state.exportLockEpoch = 6;
    state.deleteShouldFail = true;

    const outcome = await buildSubjectExportArchive({
      workspaceId: WS,
      subjectId: SUBJECT_A,
      exportId: EXPORT_ID,
    });

    expect(outcome).toEqual({ status: "FAILED", failureCode: "export_stale" });
    expect(state.storageCalls.map((c) => c.op)).toEqual(["put", "delete"]);
    // Because cleanup threw, (bucket, object_key) stay on the FAILED row so migration 0040's sweep retries.
    expect(state.exportRow.state).toBe("FAILED");
    expect(state.exportRow.object_key).toContain(EXPORT_ID);
    expect(state.exportRow.bucket).toBe("posthumous-test-bucket");
  });
});

describe("Wave 16A P1-2: removeFromMemorial scopes audience_members revocation to validated.subjectId", () => {
  it("revokes Memorial A audience membership while leaving Memorial B untouched in the same workspace", async () => {
    await removeFromMemorial({ accountId: OWNER_ACCOUNT }, { subjectId: SUBJECT_A, membershipId: MEMBERSHIP_A });

    const memA = state.audienceMembers.find((m) => m.audience_id === AUDIENCE_A);
    const memB = state.audienceMembers.find((m) => m.audience_id === AUDIENCE_B);
    expect(memA?.revoked_at).toBeInstanceOf(Date);
    expect(memB?.revoked_at).toBeNull();
  });
});

describe("Wave 16A P1-3 & P1-7: policy_epoch bumps, FOR UPDATE locks, S3 sample delete, and workspace audit chains", () => {
  it("revokeInvitation bumps policy_epoch and records workspaceId + epoch in audit_events", async () => {
    await revokeInvitation({ accountId: OWNER_ACCOUNT }, { invitationId: INVITATION_ID, subjectId: SUBJECT_A });

    expect(state.epochBumps).toContainEqual({ subjectId: SUBJECT_A, reason: "invitation.revoke" });
    expect(state.auditEvents).toContainEqual(
      expect.objectContaining({
        workspaceId: WS,
        action: "invitation.revoke",
        result: "OK",
        policyEpoch: 6,
      }),
    );
  });

  it("deleteVoiceSample bumps policy_epoch in tx, audits with workspaceId, and deletes S3 object after commit", async () => {
    const res = await deleteVoiceSample({ accountId: OWNER_ACCOUNT }, { sampleId: SAMPLE_ID });
    expect(res.status).toBe("DELETED");

    expect(state.epochBumps).toContainEqual({ subjectId: SUBJECT_A, reason: "voice.sample_delete" });
    expect(state.auditEvents).toContainEqual(
      expect.objectContaining({
        workspaceId: WS,
        action: "voice.sample_delete",
        result: "OK",
        policyEpoch: 6,
      }),
    );
    expect(state.storageCalls).toEqual([
      { op: "delete", key: state.sampleObjectKey, bucket: undefined, inTx: false },
    ]);
  });

  it("deleteVoiceSample succeeds even if best-effort post-commit S3 delete throws", async () => {
    state.deleteShouldFail = true;
    const res = await deleteVoiceSample({ accountId: OWNER_ACCOUNT }, { sampleId: SAMPLE_ID });
    expect(res.status).toBe("DELETED");
    expect(state.storageCalls.filter((c) => c.op === "delete")).toHaveLength(1);
  });

  it("recordDecision locks authority_cases FOR UPDATE, bumps policy_epoch, and records workspaceId in audit_events", async () => {
    state.subjectLifecycle = "ACTIVATION_PENDING";
    const res = await recordDecision({ accountId: OPERATOR_ACCOUNT }, { caseId: CASE_ID, decision: "APPROVE" });
    expect(res.id).toBe(CASE_ID);
    expect(state.authorityCaseLockedForUpdate).toBe(true);
    expect(state.epochBumps).toContainEqual({ subjectId: SUBJECT_A, reason: "authority_case.decision" });
    expect(state.auditEvents).toContainEqual(
      expect.objectContaining({
        workspaceId: WS,
        action: "authority_case.decision",
        result: "OK",
        policyEpoch: 6,
      }),
    );
  });

  it("records non-null workspaceId on OK and DENY audit_events across people, consent, memberships, subjects, authority-cases", async () => {
    await stopTalk({ accountId: OWNER_ACCOUNT }, { subjectId: SUBJECT_A, membershipId: MEMBERSHIP_A });
    await openCase({ accountId: OWNER_ACCOUNT }, { subjectId: SUBJECT_A });
    await recordConsentEvent(
      { accountId: OWNER_ACCOUNT },
      { subjectId: SUBJECT_A, purpose: "archive", version: 1, decision: "ACTIVE", policyVersion: "v1" },
    );
    await revokeMembership({ accountId: OWNER_ACCOUNT }, { membershipId: MEMBERSHIP_A });

    // Trigger a DENY (viewer trying to transition subject lifecycle) to prove auditAfterFailure gets workspaceId.
    await expect(
      transitionSubject({ accountId: VIEWER_ACCOUNT }, { subjectId: SUBJECT_A, event: "freeze" }),
    ).rejects.toMatchObject({ code: "forbidden" });

    for (const action of ["people.stop_talk", "authority_case.open", "consent.event", "membership.revoke"]) {
      expect(state.auditEvents).toContainEqual(expect.objectContaining({ workspaceId: WS, action, result: "OK" }));
    }
    expect(state.auditEvents).toContainEqual(
      expect.objectContaining({ workspaceId: WS, action: "subject.lifecycle", result: "DENY" }),
    );
  });
});

describe("Wave 16A P0-2 & P2-2: clean-cut proxy service, voice production guards, and HKDF playback fallback", () => {
  it("getVoiceCutPlayback returns a same-origin streaming URL and readVoiceCutAudio fetches WAV bytes outside tx", async () => {
    const meta = await getVoiceCutPlayback({ accountId: OWNER_ACCOUNT }, { replicaId: REPLICA_ID });
    expect(meta.url).toBe(`/api/v1/voice/replicas/${REPLICA_ID}/cut?stream=1`);
    expect(meta.disclosure).toBe("ORIGINAL_RECORDING");

    const audio = await readVoiceCutAudio({ accountId: OWNER_ACCOUNT }, { replicaId: REPLICA_ID });
    expect(audio.mime).toBe("audio/wav");
    expect(audio.bytes).toEqual(state.readBytesResult);
    expect(state.storageCalls).toEqual([{ op: "read", key: state.replicaCutKey, bucket: undefined, inTx: false }]);
  });

  it("guards configureVoiceRuntimeForTests outside Vitest or in production and rejects pre-configured overrides in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(() => configureVoiceRuntimeForTests({})).toThrow(/Vitest|production/i);

    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("VITEST", "");
    expect(() => configureVoiceRuntimeForTests({})).toThrow(/Vitest|production/i);

    // Pre-configure previewCache under Vitest test mode, then flip to production: must reject!
    vi.stubEnv("VITEST", "true");
    configureVoiceRuntimeForTests({
      previewCache: { read: async () => new Uint8Array(64), write: async () => undefined },
      state: new MemoryKeyStateStore(),
      fetchImpl: vi.fn(),
    });
    vi.stubEnv("NODE_ENV", "production");
    await expect(
      previewVoice({ accountId: OWNER_ACCOUNT }, { replicaId: REPLICA_ID, previewId: "greeting", language: "en" }),
    ).rejects.toThrow("mock adapters are rejected");
  });

  it("derives playback token HMAC key via domain-separated HKDF when falling back to NEON_AUTH_COOKIE_SECRET", async () => {
    const rawCookieFallback = "fallback-cookie-secret-for-unit-test-only-0123456789";
    // Build a valid minimal 16-bit PCM WAV (>= 64 bytes) for the cache hit.
    const wav = new Uint8Array(64);
    wav.set([82, 73, 70, 70], 0); // RIFF
    wav.set([87, 65, 86, 69], 8); // WAVE
    const view = new DataView(wav.buffer);
    view.setUint32(4, 56, true);
    wav.set([102, 109, 116, 32], 12); // fmt
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 1, true); // mono
    view.setUint32(24, 24000, true);
    view.setUint32(28, 48000, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    wav.set([100, 97, 116, 97], 36); // data
    view.setUint32(40, 20, true);

    configureVoiceRuntimeForTests({
      state: new MemoryKeyStateStore(),
      env: { NEON_AUTH_COOKIE_SECRET: rawCookieFallback },
      previewCache: {
        read: async () => wav,
        write: async () => undefined,
      },
    });

    const preview = await previewVoice(
      { accountId: OWNER_ACCOUNT },
      { replicaId: REPLICA_ID, previewId: "greeting", language: "en" },
    );
    expect(preview.playbackToken).toBeTruthy();

    // Must NOT validate under the raw cookie secret (proves HKDF domain separation).
    const rawCheck = checkPlaybackToken(preview.playbackToken!, rawCookieFallback, {
      replicaId: REPLICA_ID,
      previewId: "greeting",
      language: "en",
      accountId: OWNER_ACCOUNT,
    });
    expect(rawCheck).toEqual({ ok: false, reason: "playback_token" });

    // Must validate cleanly through recordPreviewEnded using the same derived key.
    const recorded = await recordPreviewEnded(
      { accountId: OWNER_ACCOUNT },
      { replicaId: REPLICA_ID, previewId: "greeting", language: "en", token: preview.playbackToken! },
    );
    expect(recorded.replicaId).toBe(REPLICA_ID);
  });
});

describe("withdrawn voice: no playback and no cached copies", () => {
  // A minimal 16-bit PCM WAV, so the cached clip is served and no speech provider is called.
  const clip = new Uint8Array(64);
  clip.set([82, 73, 70, 70, 56, 0, 0, 0, 87, 65, 86, 69, 102, 109, 116, 32, 16, 0, 0, 0, 1, 0, 1, 0, 0xc0, 0x5d, 0, 0, 0x80, 0xbb, 0, 0, 2, 0, 16, 0, 100, 97, 116, 97, 20, 0, 0, 0]);
  const cache = () => ({ read: async () => clip, write: async () => undefined });
  const preview = () => previewVoice({ accountId: OWNER_ACCOUNT }, { replicaId: REPLICA_ID, previewId: "greeting", language: "en" });

  it("refuses a preview once every heir attestation has been withdrawn", async () => {
    configureVoiceRuntimeForTests({ state: new MemoryKeyStateStore(), previewCache: cache() });
    state.replicaState = "SUSPENDED";
    state.heirAttestations = [{ id: "a1", attested_by: VIEWER_ACCOUNT, revoked_at: new Date() }];
    await expect(preview()).rejects.toMatchObject({ code: "conflict", message: "voice_withdrawn" });
    await expect(
      recordPreviewEnded({ accountId: OWNER_ACCOUNT }, { replicaId: REPLICA_ID, previewId: "greeting", language: "en", token: "x".repeat(40) }),
    ).rejects.toMatchObject({ message: "voice_withdrawn" });
  });

  it("still previews a voice suspended for another reason, or attested again after a withdrawal", async () => {
    configureVoiceRuntimeForTests({ state: new MemoryKeyStateStore(), previewCache: cache() });
    state.replicaState = "SUSPENDED";
    await expect(preview()).resolves.toMatchObject({ aiLabel: true });
    state.heirAttestations = [
      { id: "a1", attested_by: VIEWER_ACCOUNT, revoked_at: new Date() },
      { id: "a2", attested_by: OWNER_ACCOUNT, revoked_at: null },
    ];
    await expect(preview()).resolves.toMatchObject({ aiLabel: true });
  });

  it("clears this person's cached clips, and nothing else, when the voice is withdrawn", async () => {
    const { voiceSpeechCacheObjectKey, voiceCutObjectKey } = await import("@posthumous/storage");
    const mine = voiceSpeechCacheObjectKey(WS, SUBJECT_A, "c".repeat(64), "wav");
    const other = voiceSpeechCacheObjectKey(WS, SUBJECT_B, "d".repeat(64), "wav");
    const sample = voiceCutObjectKey(WS, SUBJECT_A, REPLICA_ID);
    state.cachedClipKeys = [mine, other, sample];
    state.heirAttestations = [{ id: "a1", attested_by: VIEWER_ACCOUNT, revoked_at: null }];
    await revokeHeirAttestation({ accountId: OWNER_ACCOUNT }, { subjectId: SUBJECT_A, reason: "other_heir_objects" });
    expect(state.storageCalls.filter((c) => c.op === "delete").map((c) => c.key)).toEqual([mine]);
  });
});

describe("A1: accepting the clean minute needs the token from hearing it", () => {
  const SECRET = "cut-token-secret-for-unit-test-only-0123456789";
  const CUT_SHA = "b".repeat(64);
  const accept = (token: string) => acceptVoiceCut({ accountId: OWNER_ACCOUNT }, { replicaId: REPLICA_ID, token });
  const signed = (over: Partial<{ replicaId: string; accountId: string; cutSha: string; exp: number }> = {}) =>
    signCutToken({ replicaId: REPLICA_ID, accountId: OWNER_ACCOUNT, cutSha: CUT_SHA, exp: Date.now() + 60_000, ...over }, SECRET);

  it("hands out a token with the playback address and accepts it back", async () => {
    configureVoiceRuntimeForTests({ playbackSecret: SECRET });
    const meta = await getVoiceCutPlayback({ accountId: OWNER_ACCOUNT }, { replicaId: REPLICA_ID });
    expect(meta.acceptToken).toBeTruthy();
    await expect(accept(meta.acceptToken!)).resolves.toMatchObject({ requestId: expect.any(String) });
  });

  it("refuses a missing, forged, foreign, stale or expired token", async () => {
    configureVoiceRuntimeForTests({ playbackSecret: SECRET });
    await expect(acceptVoiceCut({ accountId: OWNER_ACCOUNT }, { replicaId: REPLICA_ID } as never)).rejects.toThrow();
    await expect(accept("x".repeat(40))).rejects.toMatchObject({ message: "playback_token" });
    await expect(accept(signed({ accountId: VIEWER_ACCOUNT }))).rejects.toMatchObject({ message: "playback_mismatch" });
    await expect(accept(signed({ replicaId: SAMPLE_ID }))).rejects.toMatchObject({ message: "playback_mismatch" });
    await expect(accept(signed({ cutSha: "c".repeat(64) }))).rejects.toMatchObject({ message: "playback_mismatch" });
    await expect(accept(signed({ exp: Date.now() - 1 }))).rejects.toMatchObject({ message: "playback_expired" });
  });

  it("refuses every accept when no signing secret is configured", async () => {
    vi.stubEnv("VOICE_PLAYBACK_TOKEN_SECRET", "");
    vi.stubEnv("NEON_AUTH_COOKIE_SECRET", "");
    const meta = await getVoiceCutPlayback({ accountId: OWNER_ACCOUNT }, { replicaId: REPLICA_ID });
    expect(meta.acceptToken).toBeUndefined();
    await expect(accept(signed())).rejects.toMatchObject({ message: "playback_token" });
  });
});

describe("A5: ElevenLabs preview lines are levelled like Fish ones", () => {
  it("returns a WAV at -16 LUFS under a new cache key, still labelled AI", async () => {
    state.replicaProviderRef = "elevenlabs:0123456789ab:voice-eleven-1";
    const written: string[] = [];
    const quiet = Float32Array.from({ length: 48_000 }, (_, i) => 0.01 * Math.sin((2 * Math.PI * 440 * i) / 24_000));
    const asked: Array<{ format?: string }> = [];
    configureVoiceRuntimeForTests({
      state: new MemoryKeyStateStore(),
      env: { NEON_AUTH_COOKIE_SECRET: "cookie-secret-for-unit-test-only-0123456789" },
      previewCache: { read: async () => null, write: async (key) => void written.push(key) },
      // Named synthesiser double: a quiet tone, never a paid call.
      synthesiser: {
        async speak(_ref: unknown, _text: string, opts?: { format?: string }) {
          asked.push({ format: opts?.format });
          return { bytes: encodeWav(quiet, 24_000), mime: "audio/wav" };
        },
      } as never,
    });

    const preview = await previewVoice({ accountId: OWNER_ACCOUNT }, { replicaId: REPLICA_ID, previewId: "greeting", language: "en" });

    expect(asked.every((call) => call.format === "wav")).toBe(true);
    expect(preview.mime).toBe("audio/wav");
    expect(preview.aiLabel).toBe(true);
    expect(written).toHaveLength(1);
    expect(written[0]!.endsWith(".wav")).toBe(true);
    const parsed = parseWav(preview.bytes);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const reading = measureLoudness(parsed.wav.samples, parsed.wav.sampleRate);
    expect(reading.integratedLufs).toBeGreaterThan(-17);
    expect(reading.integratedLufs).toBeLessThan(-15);
    expect(reading.truePeakDbtp).toBeLessThanOrEqual(-1);
  });
});
