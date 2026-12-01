import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Tx } from "../../src/index";

const testUrl = process.env.NEON_POSTGRES_URL_TEST;
if (!testUrl) throw new Error("NEON_POSTGRES_URL_TEST is required for integration tests");
if (testUrl === process.env.NEON_POSTGRES_URL) throw new Error("integration tests must not target the primary branch");
process.env.NEON_POSTGRES_URL = testUrl;
delete process.env.NEON_POSTGRES_URL_DIRECT;

const { closeDb, resolveAccount, sql, withActor, withOwner } = await import("../../src/index");
const { migrate } = await import("../../src/migrate");

const run = randomUUID().slice(0, 8);
const ident = (n: string) => ({ issuer: "fixture", sub: `voice-${run}-${n}`, email: `${n}-${run}@example.test`, name: n });
let owner: string, subjectAcct: string, executor: string, viewer: string, outsider: string;
let ws: string, subj: string;

const as = <T>(accountId: string, fn: (tx: Tx) => Promise<T>) => withActor({ accountId }, fn);
const epochOf = async () =>
  Number((await withOwner((tx) => tx.selectFrom("subjects").select("policy_epoch").where("id", "=", subj).executeTakeFirstOrThrow())).policy_epoch);
const consent = (actor: string, version: number, decision: string) =>
  as(actor, (tx) => tx.insertInto("consent_events").values({
    workspace_id: ws, subject_id: subj, version, purpose: "voice_replica", decision, policy_version: "voice-terms-2026-12", actor_account_id: actor,
  }).execute());
const newReplica = (actor: string, consentVersion: number) =>
  as(actor, async (tx) => (await tx.insertInto("replicas").values({
    workspace_id: ws, subject_id: subj, modality: "VOICE", provider_id: "elevenlabs", consent_version: consentVersion,
    created_by: actor, display_name: "Fixture voice", language: "vi",
  }).returning("id").executeTakeFirstOrThrow()).id);
const setState = (actor: string, id: string, state: string, ref?: string) =>
  as(actor, (tx) => tx.updateTable("replicas").set({ state, ...(ref ? { opaque_provider_ref: ref } : {}) }).where("id", "=", id).execute());
const stateOf = async (id: string) =>
  (await withOwner((tx) => tx.selectFrom("replicas").select("state").where("id", "=", id).executeTakeFirstOrThrow())).state;

beforeAll(async () => {
  await migrate({ log: () => {} });
  const ids = await Promise.all(["owner", "subject", "executor", "viewer", "outsider"].map((n) => resolveAccount(ident(n))));
  [owner, subjectAcct, executor, viewer, outsider] = ids as [string, string, string, string, string];
  ws = await as(owner, async (tx) => (await sql<{ id: string }>`select app.create_workspace(${`V ${run}`}) as id`.execute(tx)).rows[0]!.id);
  subj = await as(owner, async (tx) => {
    const id = (await tx.insertInto("subjects").values({ workspace_id: ws, display_name: "Fixture", is_fixture: true, owner_account_id: owner })
      .returning("id").executeTakeFirstOrThrow()).id;
    const m = (account_id: string, role: string) => ({ workspace_id: ws, account_id, subject_id: id, role, granted_by: owner });
    await tx.insertInto("memberships").values([m(subjectAcct, "SUBJECT"), m(executor, "EXECUTOR"), m(viewer, "VIEWER")]).execute();
    return id;
  });
}, 180_000);

afterAll(async () => { await closeDb(); });

describe("replica lifecycle guard (ADR 0007)", () => {
  it("only the owner or subject creates a replica, starting DISABLED without a provider reference", async () => {
    await expect(newReplica(viewer, 1)).rejects.toThrow(/row-level security/);
    await expect(newReplica(executor, 1)).rejects.toThrow(/row-level security/);
    await expect(newReplica(outsider, 1)).rejects.toThrow(/row-level security/);
    await expect(as(owner, (tx) => tx.insertInto("replicas").values({
      workspace_id: ws, subject_id: subj, modality: "VOICE", provider_id: "elevenlabs", consent_version: 1, created_by: owner, state: "ACTIVE",
    }).execute())).rejects.toThrow(/start DISABLED/);
  });

  it("refuses provisioning without active consent at the recorded version", async () => {
    const id = await newReplica(owner, 1);
    await setState(owner, id, "ELIGIBILITY_PENDING");
    await expect(setState(owner, id, "PROVISIONING")).rejects.toThrow(/requires active consent/);
    await consent(owner, 1, "PENDING");
    await consent(owner, 1, "VERIFIED");
    await expect(setState(owner, id, "PROVISIONING")).rejects.toThrow(/requires active consent/);
    await consent(owner, 1, "ACTIVE");
    await setState(owner, id, "PROVISIONING");
    expect(await stateOf(id)).toBe("PROVISIONING");
  });

  it("walks the legal path, rejects skips, and bumps the epoch on activation", async () => {
    const id = await newReplica(subjectAcct, 1);
    await expect(setState(subjectAcct, id, "ACTIVE")).rejects.toThrow(/not allowed/);
    await setState(subjectAcct, id, "ELIGIBILITY_PENDING");
    await setState(subjectAcct, id, "PROVISIONING");
    await expect(as(subjectAcct, (tx) => tx.updateTable("replicas").set({ opaque_provider_ref: "voice_x" }).where("id", "=", id).execute()))
      .rejects.toThrow(/provider reference/);
    await setState(subjectAcct, id, "VALIDATING", "voice_fixture_ref");
    await setState(subjectAcct, id, "APPROVED");
    const e0 = await epochOf();
    await setState(subjectAcct, id, "ACTIVE");
    expect(await epochOf()).toBe(e0 + 1);
    await expect(as(viewer, (tx) => tx.updateTable("replicas").set({ state: "SUSPENDED" }).where("id", "=", id).execute()))
      .resolves.toEqual([expect.objectContaining({ numUpdatedRows: 0n })]);
    await expect(as(owner, (tx) => tx.updateTable("replicas").set({ provider_id: "other" }).where("id", "=", id).execute()))
      .rejects.toThrow(/immutable/);
  });

  it("revoking voice consent suspends active replicas and starts deletion", async () => {
    const live = (await withOwner((tx) => tx.selectFrom("replicas").select(["id", "state"]).where("subject_id", "=", subj).execute()));
    expect(live.some((r) => r.state === "ACTIVE")).toBe(true);
    await consent(executor, 1, "REVOKED");
    const after = await withOwner((tx) => tx.selectFrom("replicas").select(["id", "state"]).where("subject_id", "=", subj).execute());
    expect(after.length).toBeGreaterThanOrEqual(2);
    for (const r of after) expect(r.state).toBe("DELETING");
  });
});

describe("voice samples and speech usage", () => {
  const sample = (actor: string, sha: string) => ({
    workspace_id: ws, subject_id: subj, uploaded_by: actor, source: "RECORDED", object_key: `voice/${run}/${sha}.wav`,
    sha256: sha, bytes: 1000, duration_ms: 1000, sample_rate: 48000, metrics: JSON.stringify({ rms_dbfs: -20 }),
  });

  it("lets the owner and subject add samples; viewers and outsiders see none", async () => {
    const sha = "a".repeat(64);
    await as(subjectAcct, (tx) => tx.insertInto("voice_samples").values(sample(subjectAcct, sha)).execute());
    await expect(as(viewer, (tx) => tx.insertInto("voice_samples").values(sample(viewer, "b".repeat(64))).execute()))
      .rejects.toThrow(/row-level security/);
    await expect(as(owner, (tx) => tx.insertInto("voice_samples").values(sample(subjectAcct, "c".repeat(64))).execute()))
      .rejects.toThrow(/row-level security/);
    expect(await as(viewer, (tx) => tx.selectFrom("voice_samples").select("id").where("subject_id", "=", subj).execute())).toHaveLength(0);
    expect(await as(outsider, (tx) => tx.selectFrom("voice_samples").select("id").execute())).toHaveLength(0);
    expect(await as(executor, (tx) => tx.selectFrom("voice_samples").select("id").where("subject_id", "=", subj).execute())).toHaveLength(1);
  });

  it("accepts metadata-only usage rows and rejects malformed fingerprints", async () => {
    await as(owner, (tx) => tx.insertInto("speech_usage").values({
      workspace_id: ws, account_id: owner, provider: "elevenlabs", key_fp: "0123456789ab", feature: "stt_batch",
      units: 9.5, unit_kind: "audio_seconds", status: "OK", request_id: "req_fixture",
    }).execute());
    await expect(as(owner, (tx) => tx.insertInto("speech_usage").values({
      workspace_id: ws, account_id: owner, provider: "elevenlabs", key_fp: "sk_not_a_fingerprint", feature: "stt_batch",
      units: 1, unit_kind: "audio_seconds", status: "OK",
    }).execute())).rejects.toThrow(/check constraint/);
    expect(await as(viewer, (tx) => tx.selectFrom("speech_usage").select("id").execute())).toHaveLength(0);
    expect(await as(owner, (tx) => tx.selectFrom("speech_usage").select("id").where("workspace_id", "=", ws).execute())).toHaveLength(1);
  });
});
