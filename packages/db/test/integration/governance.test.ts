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
const ident = (n: string, issuer = "fixture") => ({ issuer, sub: `gov-${run}-${n}`, email: `${n}-${run}@example.test`, name: n });
let owner: string, subjectAcct: string, executor: string, viewer: string, contributor: string, reviewer1: string, reviewer2: string,
  ownerB: string, realOwner: string;
let ws: string, wsB: string, subj: string, realWs: string, realSubj: string;

const as = <T>(accountId: string, fn: (tx: Tx) => Promise<T>) => withActor({ accountId }, fn);
const epochOf = async (id: string) => Number((await withOwner((tx) => tx.selectFrom("subjects").select("policy_epoch").where("id", "=", id).executeTakeFirstOrThrow())).policy_epoch);
const consent = (actor: string, purpose: string, version: number, decision: string) => as(actor, (tx) => tx.insertInto("consent_events").values({
  workspace_id: ws, subject_id: subj, version, purpose, decision, policy_version: "pilot-2026-12", actor_account_id: actor }).execute());
const consentState = (purpose: string) => withOwner((tx) => tx.selectFrom("consent_state").select(["state", "version"])
  .where("subject_id", "=", subj).where("purpose", "=", purpose).executeTakeFirst());
const setLifecycle = (actor: string, id: string, state: string) =>
  as(actor, (tx) => tx.updateTable("subjects").set({ lifecycle_state: state }).where("id", "=", id).execute());

beforeAll(async () => {
  await migrate({ log: () => {} });
  const ids = await Promise.all(["owner", "subject", "executor", "viewer", "contributor", "rev1", "rev2", "ownerB"].map((n) => resolveAccount(ident(n))));
  [owner, subjectAcct, executor, viewer, contributor, reviewer1, reviewer2, ownerB] = ids as [string, string, string, string, string, string, string, string];
  realOwner = await resolveAccount(ident("real", "https://auth.example.test"));
  ws = await as(owner, async (tx) => (await sql<{ id: string }>`select app.create_workspace(${`G ${run}`}) as id`.execute(tx)).rows[0]!.id);
  wsB = await as(ownerB, async (tx) => (await sql<{ id: string }>`select app.create_workspace(${`GB ${run}`}) as id`.execute(tx)).rows[0]!.id);
  subj = await as(owner, async (tx) => {
    const id = (await tx.insertInto("subjects").values({ workspace_id: ws, display_name: "Fixture", is_fixture: true, owner_account_id: owner })
      .returning("id").executeTakeFirstOrThrow()).id;
    const m = (account_id: string, role: string) => ({ workspace_id: ws, account_id, subject_id: id, role, granted_by: owner });
    await tx.insertInto("memberships").values([m(subjectAcct, "SUBJECT"), m(executor, "EXECUTOR"), m(viewer, "VIEWER"),
      m(contributor, "CONTRIBUTOR"), m(reviewer1, "REVIEWER"), m(reviewer2, "REVIEWER")]).execute();
    return id;
  });
  realWs = await as(realOwner, async (tx) => (await sql<{ id: string }>`select app.create_workspace(${`R ${run}`}) as id`.execute(tx)).rows[0]!.id);
  realSubj = await as(realOwner, async (tx) => (await tx.insertInto("subjects").values({ workspace_id: realWs, display_name: "Real" })
    .returning("id").executeTakeFirstOrThrow()).id);
  // Trust operators are provisioned out of band (no application path grants TRUST_OPERATOR).
  await withOwner((tx) => tx.insertInto("memberships").values([
    { workspace_id: ws, account_id: reviewer1, subject_id: subj, role: "TRUST_OPERATOR", granted_by: owner },
    { workspace_id: ws, account_id: reviewer2, subject_id: subj, role: "TRUST_OPERATOR", granted_by: owner }]).execute());
}, 180_000);

afterAll(async () => { await closeDb(); });

describe("consent fold (BUILD.md §3 consent state machine)", () => {
  it("folds PENDING -> VERIFIED -> ACTIVE -> REVOKED and bumps the epoch on each event", async () => {
    const e0 = await epochOf(subj);
    await consent(subjectAcct, "posthumous_text", 1, "PENDING");
    await consent(subjectAcct, "posthumous_text", 1, "VERIFIED");
    await consent(subjectAcct, "posthumous_text", 1, "ACTIVE");
    expect(await consentState("posthumous_text")).toEqual({ state: "ACTIVE", version: 1 });
    await consent(subjectAcct, "posthumous_text", 1, "REVOKED");
    expect(await consentState("posthumous_text")).toEqual({ state: "REVOKED", version: 1 });
    expect(await epochOf(subj)).toBe(e0 + 4);
  });

  it("rejects skipping verification and reviving a revoked version; a new grant is a new version", async () => {
    await expect(consent(subjectAcct, "archive", 1, "ACTIVE")).rejects.toThrow(/not allowed/);
    await expect(consent(subjectAcct, "posthumous_text", 1, "ACTIVE")).rejects.toThrow(/not allowed|duplicate/);
    await consent(subjectAcct, "posthumous_text", 2, "PENDING");
    expect(await consentState("posthumous_text")).toEqual({ state: "PENDING", version: 2 });
    await expect(consent(subjectAcct, "posthumous_text", 1, "PENDING")).rejects.toThrow(/not allowed|duplicate/);
  });

  it("an executor may revoke consent but never grant it", async () => {
    await expect(consent(executor, "voice_replica", 1, "PENDING")).rejects.toThrow(/row-level security/);
    await consent(subjectAcct, "export", 1, "PENDING");
    await consent(executor, "export", 1, "REVOKED");
    expect(await consentState("export")).toEqual({ state: "REVOKED", version: 1 });
  });

  it("no application role can write consent_state or rewrite consent events", async () => {
    await expect(as(owner, (tx) => tx.updateTable("consent_state").set({ state: "ACTIVE" }).where("subject_id", "=", subj).executeTakeFirst()))
      .resolves.toMatchObject({ numUpdatedRows: 0n });
    await expect(as(owner, (tx) => tx.insertInto("consent_state").values({ workspace_id: ws, subject_id: subj, purpose: "face_replica", version: 1,
      state: "ACTIVE", event_id: randomUUID() }).execute())).rejects.toThrow(/row-level security/);
    await expect(withOwner((tx) => tx.updateTable("consent_events").set({ decision: "ACTIVE" }).where("subject_id", "=", subj).execute()))
      .rejects.toThrow(/append-only/);
  });
});

describe("privilege escalation is denied in the database (BUILD.md §3 roles)", () => {
  it("viewers and contributors cannot create grants, audiences or invitations", async () => {
    for (const actor of [viewer, contributor]) {
      await expect(as(actor, (tx) => tx.insertInto("grants").values({ workspace_id: ws, subject_id: subj, grantee_account_id: actor,
        action: "EXPORT", granted_by: actor }).execute())).rejects.toThrow(/row-level security/);
      await expect(as(actor, (tx) => tx.insertInto("audiences").values({ workspace_id: ws, subject_id: subj, name: "mine" }).execute()))
        .rejects.toThrow(/row-level security/);
      await expect(as(actor, (tx) => tx.insertInto("invitations").values({ workspace_id: ws, subject_id: subj, token_sha256: randomUUID(),
        role: "VIEWER", expires_at: new Date(Date.now() + 3_600_000), created_by: actor }).execute())).rejects.toThrow(/row-level security/);
    }
  });

  it("an executor can invite viewers but not other executors", async () => {
    const inv = (role: string) => as(executor, (tx) => tx.insertInto("invitations").values({ workspace_id: ws, subject_id: subj,
      token_sha256: randomUUID(), role, expires_at: new Date(Date.now() + 3_600_000), created_by: executor }).execute());
    await expect(inv("VIEWER")).resolves.toBeDefined();
    await expect(inv("EXECUTOR")).rejects.toThrow(/row-level security/);
  });

  it("viewers see only their own grants and no invitations", async () => {
    await as(owner, (tx) => tx.insertInto("grants").values({ workspace_id: ws, subject_id: subj, grantee_account_id: contributor,
      action: "CONTRIBUTE", granted_by: owner }).execute());
    await as(viewer, async (tx) => {
      expect(await tx.selectFrom("grants").select("grantee_account_id").where("subject_id", "=", subj)
        .where("grantee_account_id", "<>", viewer).execute()).toHaveLength(0);
      expect(await tx.selectFrom("invitations").select("id").execute()).toHaveLength(0);
    });
  });

  it("nobody can delete governance rows; grants change only by one-way revocation", async () => {
    const g = await as(owner, async (tx) => (await tx.insertInto("grants").values({ workspace_id: ws, subject_id: subj,
      grantee_account_id: viewer, action: "MEMORIAL_TEXT", granted_by: owner }).returning("id").executeTakeFirstOrThrow()).id);
    const del = await as(owner, (tx) => tx.deleteFrom("grants").where("id", "=", g).executeTakeFirst());
    expect(Number(del.numDeletedRows)).toBe(0);
    await expect(as(owner, (tx) => tx.updateTable("grants").set({ action: "EXPORT" }).where("id", "=", g).execute())).rejects.toThrow(/immutable/);
    const e0 = await epochOf(subj);
    await as(owner, (tx) => tx.updateTable("grants").set({ revoked_at: new Date() }).where("id", "=", g).execute());
    expect(await epochOf(subj)).toBe(e0 + 1);
    await expect(as(owner, (tx) => tx.updateTable("grants").set({ revoked_at: null }).where("id", "=", g).execute())).rejects.toThrow(/immutable/);
  });

  it("revoked membership is terminal", async () => {
    const extra = await resolveAccount(ident(`x-${randomUUID().slice(0, 6)}`));
    const id = await as(owner, async (tx) => (await tx.insertInto("memberships").values({ workspace_id: ws, account_id: extra, subject_id: subj,
      role: "VIEWER", granted_by: owner }).returning("id").executeTakeFirstOrThrow()).id);
    await as(owner, (tx) => tx.updateTable("memberships").set({ status: "REVOKED" }).where("id", "=", id).execute());
    const row = await withOwner((tx) => tx.selectFrom("memberships").select(["status", "revoked_at"]).where("id", "=", id).executeTakeFirstOrThrow());
    expect(row.status).toBe("REVOKED");
    expect(row.revoked_at).not.toBeNull();
    await expect(as(owner, (tx) => tx.updateTable("memberships").set({ status: "ACTIVE" }).where("id", "=", id).execute())).rejects.toThrow(/terminal/);
  });
});

describe("two tenants (BUILD.md §13 B01 acceptance)", () => {
  it("tenant B cannot read or write tenant A governance rows", async () => {
    await as(ownerB, async (tx) => {
      for (const t of ["grants", "audiences", "invitations", "consent_state", "authority_cases", "consent_events"] as const) {
        expect(await tx.selectFrom(t).select("workspace_id").where("workspace_id", "=", ws).execute()).toHaveLength(0);
      }
    });
    await expect(as(ownerB, (tx) => tx.insertInto("grants").values({ workspace_id: ws, subject_id: subj, grantee_account_id: ownerB,
      action: "ARCHIVE_VIEW", granted_by: ownerB }).execute())).rejects.toThrow(/row-level security/);
    await expect(as(ownerB, (tx) => tx.insertInto("consent_events").values({ workspace_id: ws, subject_id: subj, version: 9, purpose: "archive",
      decision: "PENDING", policy_version: "x", actor_account_id: ownerB }).execute())).rejects.toThrow(/row-level security/);
    await expect(as(ownerB, (tx) => sql`select app.bump_policy_epoch(${subj}, 'x')`.execute(tx))).rejects.toThrow(/not permitted/);
    const r = await as(ownerB, (tx) => tx.updateTable("subjects").set({ lifecycle_state: "FROZEN" }).where("id", "=", subj).executeTakeFirst());
    expect(Number(r.numUpdatedRows)).toBe(0);
    expect(wsB).not.toBe(ws);
  });

  it("a non-fixture account cannot mint fixture subjects", async () => {
    await expect(as(realOwner, (tx) => tx.insertInto("subjects").values({ workspace_id: realWs, display_name: "x", is_fixture: true }).execute()))
      .rejects.toThrow(/fixture/);
  });
});

describe("subject lifecycle guard (BUILD.md §3 state machines)", () => {
  it("rejects skipping states and remembers the pre-freeze state", async () => {
    await expect(setLifecycle(owner, subj, "ACTIVE_MEMORIAL")).rejects.toThrow(/death attestation/);
    await expect(setLifecycle(owner, subj, "CAPTURING")).rejects.toThrow(/not allowed/);
    for (const s of ["ENROLLED", "CAPTURING", "REVIEW_READY"]) await setLifecycle(owner, subj, s);
    const e0 = await epochOf(subj);
    await setLifecycle(owner, subj, "FROZEN");
    expect(await epochOf(subj)).toBe(e0 + 1);
    await expect(setLifecycle(owner, subj, "SEALED_LIVING")).rejects.toThrow(/not allowed/);
    await setLifecycle(owner, subj, "REVIEW_READY");
    await expect(as(owner, (tx) => tx.updateTable("subjects").set({ frozen_from_state: "ACTIVE_MEMORIAL" }).where("id", "=", subj).execute()))
      .rejects.toThrow(/managed/);
  });

  it("activation needs an approved case with two independent reviewers, never the requester", async () => {
    await setLifecycle(owner, subj, "SEALED_LIVING");
    await setLifecycle(executor, subj, "ACTIVATION_PENDING");
    await expect(setLifecycle(owner, subj, "ACTIVE_MEMORIAL")).rejects.toThrow(/approved authority case/);

    const caseId = await as(executor, async (tx) => (await tx.insertInto("authority_cases").values({ workspace_id: ws, subject_id: subj,
      type: "ACTIVATION", requester_id: executor }).returning("id").executeTakeFirstOrThrow()).id);
    const decide = (actor: string, reviewerId: string, decision: string, status?: string) => as(actor, (tx) => tx.updateTable("authority_cases").set({
      reviewer_decisions: sql`reviewer_decisions || ${JSON.stringify([{ reviewer_id: reviewerId, decision }])}::jsonb`,
      ...(status ? { status } : {}) }).where("id", "=", caseId).execute());

    await expect(decide(executor, executor, "APPROVE")).rejects.toThrow(/requester cannot review/);
    await expect(decide(reviewer1, reviewer2, "APPROVE")).rejects.toThrow(/own decision/);
    await decide(reviewer1, reviewer1, "APPROVE");
    await expect(decide(reviewer1, reviewer1, "APPROVE")).rejects.toThrow(/decides once/);
    await expect(as(reviewer1, (tx) => tx.updateTable("authority_cases").set({ status: "APPROVED" }).where("id", "=", caseId).execute()))
      .rejects.toThrow(/quorum/);
    await expect(as(reviewer1, (tx) => tx.updateTable("authority_cases").set({ required_approvals: 1 }).where("id", "=", caseId).execute()))
      .rejects.toThrow(/immutable/);
    await decide(reviewer2, reviewer2, "APPROVE", "APPROVED");
    await setLifecycle(owner, subj, "ACTIVE_MEMORIAL");
    const s = await withOwner((tx) => tx.selectFrom("subjects").select("lifecycle_state").where("id", "=", subj).executeTakeFirstOrThrow());
    expect(s.lifecycle_state).toBe("ACTIVE_MEMORIAL");
  });

  it("real (non-fixture) subjects cannot be activated while the activation flag is off", async () => {
    for (const s of ["ENROLLED", "CAPTURING", "REVIEW_READY", "SEALED_LIVING", "ACTIVATION_PENDING"]) await setLifecycle(realOwner, realSubj, s);
    await withOwner(async (tx) => {
      await tx.insertInto("authority_cases").values({ workspace_id: realWs, subject_id: realSubj, type: "ACTIVATION", requester_id: realOwner,
        status: "APPROVED", required_approvals: 2 }).execute();
    });
    await expect(setLifecycle(realOwner, realSubj, "ACTIVE_MEMORIAL")).rejects.toThrow(/real subjects is blocked/);
  });

  it("deletion is one-way through DELETION_PENDING", async () => {
    await setLifecycle(owner, subj, "DELETION_PENDING");
    await expect(setLifecycle(owner, subj, "FROZEN")).rejects.toThrow(/not allowed/);
    await expect(setLifecycle(owner, subj, "ACTIVE_MEMORIAL")).rejects.toThrow(/not allowed/);
    const outbox = await withOwner((tx) => tx.selectFrom("outbox").select("payload").where("aggregate_id", "=", subj)
      .where("event_type", "=", "subject.lifecycle_changed").execute());
    expect(outbox.map((o) => (o.payload as { to: string }).to)).toContain("DELETION_PENDING");
  });
});
