import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const testUrl = process.env.NEON_POSTGRES_URL_TEST;
if (!testUrl) throw new Error("NEON_POSTGRES_URL_TEST is required for integration tests");
if (testUrl === process.env.NEON_POSTGRES_URL) throw new Error("integration tests must not target the primary branch");
process.env.NEON_POSTGRES_URL = testUrl;
delete process.env.NEON_POSTGRES_URL_DIRECT;

const { closeDb, resolveAccount, sql, withActor, withJob, withOwner } = await import("../../src/index");
const { migrate } = await import("../../src/migrate");

const run = randomUUID().slice(0, 8);
let ownerA: string, ownerB: string, viewer: string, outsider: string;
let wsA: string, wsB: string, subjA: string, audA: string, approvedAsset: string, pendingAsset: string, otherAudAsset: string;

const ident = (n: string) => ({ issuer: "fixture", sub: `${run}-${n}`, email: `${n}-${run}@example.test`, name: n });

beforeAll(async () => {
  await migrate({ log: () => {} });
  ownerA = await resolveAccount(ident("ownerA"));
  ownerB = await resolveAccount(ident("ownerB"));
  viewer = await resolveAccount(ident("viewer"));
  outsider = await resolveAccount(ident("outsider"));

  wsA = await withActor({ accountId: ownerA }, async (tx) =>
    (await sql<{ id: string }>`select app.create_workspace(${`A ${run}`}) as id`.execute(tx)).rows[0]!.id);
  wsB = await withActor({ accountId: ownerB }, async (tx) =>
    (await sql<{ id: string }>`select app.create_workspace(${`B ${run}`}) as id`.execute(tx)).rows[0]!.id);

  await withActor({ accountId: ownerA }, async (tx) => {
    subjA = (await tx.insertInto("subjects").values({ workspace_id: wsA, display_name: "Fixture Subject", is_fixture: true, owner_account_id: ownerA })
      .returning("id").executeTakeFirstOrThrow()).id;
    audA = (await tx.insertInto("audiences").values({ workspace_id: wsA, subject_id: subjA, name: "family" }).returning("id").executeTakeFirstOrThrow()).id;
    const audOther = (await tx.insertInto("audiences").values({ workspace_id: wsA, subject_id: subjA, name: "friends" }).returning("id").executeTakeFirstOrThrow()).id;
    await tx.insertInto("memberships").values({ workspace_id: wsA, account_id: viewer, subject_id: subjA, role: "VIEWER", granted_by: ownerA }).execute();
    await tx.insertInto("audience_members").values({ audience_id: audA, workspace_id: wsA, account_id: viewer }).execute();
    const asset = (state: string, audience_id: string) => tx.insertInto("assets")
      .values({ workspace_id: wsA, subject_id: subjA, uploader_id: ownerA, kind: "TEXT", rights_assertion: "owner", state, audience_id, source_origin: "FIXTURE" })
      .returning("id").executeTakeFirstOrThrow();
    approvedAsset = (await asset("APPROVED", audA)).id;
    pendingAsset = (await asset("REVIEW_REQUIRED", audA)).id;
    otherAudAsset = (await asset("APPROVED", audOther)).id;
  });
}, 120_000);

afterAll(async () => {
  await closeDb();
});

describe("workspace isolation (posthumous_app)", () => {
  it("hides another tenant's workspace, subjects and assets", async () => {
    await withActor({ accountId: ownerB }, async (tx) => {
      expect(await tx.selectFrom("workspaces").select("id").where("id", "=", wsA).execute()).toHaveLength(0);
      expect(await tx.selectFrom("subjects").select("id").where("workspace_id", "=", wsA).execute()).toHaveLength(0);
      expect(await tx.selectFrom("assets").select("id").where("workspace_id", "=", wsA).execute()).toHaveLength(0);
      expect(await tx.selectFrom("memberships").select("id").where("workspace_id", "=", wsA).execute()).toHaveLength(0);
    });
  });

  it("rejects writes into another tenant's workspace", async () => {
    await expect(withActor({ accountId: ownerB }, (tx) =>
      tx.insertInto("subjects").values({ workspace_id: wsA, display_name: "intruder" }).execute())).rejects.toThrow(/row-level security/);
  });

  it("silently affects zero rows when updating another tenant's subject", async () => {
    const r = await withActor({ accountId: ownerB }, (tx) =>
      tx.updateTable("subjects").set({ display_name: "hijacked" }).where("id", "=", subjA).executeTakeFirst());
    expect(Number(r.numUpdatedRows)).toBe(0);
  });

  it("does not let an outsider read anything in either workspace", async () => {
    await withActor({ accountId: outsider }, async (tx) => {
      expect(await tx.selectFrom("workspaces").select("id").execute()).toHaveLength(0);
      expect(await tx.selectFrom("assets").select("id").execute()).toHaveLength(0);
    });
  });

  it("refuses non-uuid actor ids before touching the database", async () => {
    await expect(withActor({ accountId: "' or 1=1 --" }, async () => 1)).rejects.toThrow(/uuid/);
  });
});

describe("audience visibility", () => {
  it("shows viewers only approved assets in their live audiences", async () => {
    const ids = await withActor({ accountId: viewer }, async (tx) =>
      (await tx.selectFrom("assets").select("id").where("workspace_id", "=", wsA).execute()).map((r) => r.id));
    expect(ids).toContain(approvedAsset);
    expect(ids).not.toContain(pendingAsset);
    expect(ids).not.toContain(otherAudAsset);
  });

  it("revoking workspace membership removes access even when the audience row lingers", async () => {
    await withActor({ accountId: ownerA }, (tx) =>
      tx.updateTable("memberships").set({ status: "REVOKED", revoked_at: new Date() })
        .where("account_id", "=", viewer).where("workspace_id", "=", wsA).execute());
    const ids = await withActor({ accountId: viewer }, async (tx) =>
      (await tx.selectFrom("assets").select("id").execute()).map((r) => r.id));
    expect(ids).toHaveLength(0);
  });
});

describe("job scope (posthumous_worker)", () => {
  it("confines a job to its workspace", async () => {
    await withJob({ workspaceId: wsB }, async (tx) => {
      expect(await tx.selectFrom("assets").select("id").where("workspace_id", "=", wsA).execute()).toHaveLength(0);
      expect(await tx.selectFrom("subjects").select("id").execute()).toHaveLength(0);
    });
    await withJob({ workspaceId: wsA, subjectId: subjA }, async (tx) => {
      expect((await tx.selectFrom("assets").select("id").execute()).length).toBe(3);
    });
  });

  it("cannot bump the policy epoch of a subject outside its scope", async () => {
    await expect(withJob({ workspaceId: wsB }, (tx) =>
      sql`select app.bump_policy_epoch(${subjA}, 'test')`.execute(tx))).rejects.toThrow(/not permitted/);
  });
});

describe("append-only ledgers", () => {
  it("records a hash-chained audit event per workspace creation", async () => {
    const rows = await withOwner((tx) => tx.selectFrom("audit_events").select(["action", "integrity_hash", "prev_hash"])
      .where("workspace_id", "=", wsA).orderBy("occurred_at").orderBy("id").execute());
    expect(rows[0]?.action).toBe("workspace.create");
    expect(rows[0]?.prev_hash).toBeNull();
    expect(rows[0]?.integrity_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("rejects audit updates and deletes, even for the owner role", async () => {
    await expect(withOwner((tx) => tx.updateTable("audit_events").set({ result: "TAMPERED" }).where("workspace_id", "=", wsA).execute()))
      .rejects.toThrow(/append-only/);
    await expect(withOwner((tx) => tx.deleteFrom("audit_events").where("workspace_id", "=", wsA).execute()))
      .rejects.toThrow(/append-only/);
  });

  it("bumps subject and workspace epochs and emits an outbox event", async () => {
    const before = await withOwner((tx) => tx.selectFrom("subjects").select("policy_epoch").where("id", "=", subjA).executeTakeFirstOrThrow());
    await withActor({ accountId: ownerA }, (tx) => sql`select app.bump_policy_epoch(${subjA}, 'test')`.execute(tx));
    const after = await withOwner((tx) => tx.selectFrom("subjects").select("policy_epoch").where("id", "=", subjA).executeTakeFirstOrThrow());
    expect(Number(after.policy_epoch)).toBe(Number(before.policy_epoch) + 1);
    const ev = await withOwner((tx) => tx.selectFrom("outbox").select("event_type").where("workspace_id", "=", wsA)
      .where("event_type", "=", "policy_epoch.bumped").execute());
    expect(ev.length).toBeGreaterThan(0);
  });
});
