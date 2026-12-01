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
const ident = (n: string) => ({ issuer: "fixture", sub: `posthumous-${run}-${n}`, email: `${n}-${run}@example.test`, name: n });
let owner: string, executor: string, other: string, ws: string;

const as = <T>(accountId: string, fn: (tx: Tx) => Promise<T>) => withActor({ accountId }, fn);
const newSubject = () =>
  as(owner, async (tx) => (await tx.insertInto("subjects").values({ workspace_id: ws, display_name: "Fixture", is_fixture: true, owner_account_id: owner })
    .returning("id").executeTakeFirstOrThrow()).id);
const attest = (actor: string, subj: string) =>
  as(actor, (tx) => tx.updateTable("subjects").set({ deceased_attested_at: new Date(), deceased_attested_by: actor }).where("id", "=", subj).execute());
const consent = async (subj: string, purpose: string) => {
  for (const decision of ["PENDING", "VERIFIED", "ACTIVE"]) {
    await as(owner, (tx) => tx.insertInto("consent_events").values({
      workspace_id: ws, subject_id: subj, version: 1, purpose, decision, policy_version: "posthumous-terms-2026-12", actor_account_id: owner,
    }).execute());
  }
};
const open = (actor: string, subj: string) =>
  as(actor, (tx) => tx.updateTable("subjects").set({ lifecycle_state: "ACTIVE_MEMORIAL" }).where("id", "=", subj).execute());
const row = (subj: string) => withOwner((tx) => tx.selectFrom("subjects").selectAll().where("id", "=", subj).executeTakeFirstOrThrow());

beforeAll(async () => {
  await migrate({ log: () => {} });
  [owner, executor, other] = (await Promise.all(["owner", "executor", "other"].map((n) => resolveAccount(ident(n))))) as [string, string, string];
  ws = await as(owner, async (tx) => (await sql<{ id: string }>`select app.create_workspace(${`P ${run}`}) as id`.execute(tx)).rows[0]!.id);
}, 180_000);

afterAll(async () => { await closeDb(); });

describe("posthumous memorial path (ADR 0008)", () => {
  it("opens DRAFT -> ACTIVE_MEMORIAL only after attestation and posthumous_text consent, bumping the epoch", async () => {
    const subj = await newSubject();
    await expect(open(owner, subj)).rejects.toThrow(/death attestation/);
    await attest(owner, subj);
    await expect(open(owner, subj)).rejects.toThrow(/posthumous_text consent/);
    await consent(subj, "posthumous_text");
    const before = Number((await row(subj)).policy_epoch);
    await open(owner, subj);
    const after = await row(subj);
    expect(after.lifecycle_state).toBe("ACTIVE_MEMORIAL");
    expect(Number(after.policy_epoch)).toBe(before + 1);
  });

  it("records the attestation once, from the owner, while the subject is a draft", async () => {
    const subj = await newSubject();
    await as(owner, (tx) => tx.insertInto("memberships").values({ workspace_id: ws, account_id: executor, subject_id: subj, role: "EXECUTOR", granted_by: owner }).execute());
    await expect(attest(executor, subj)).rejects.toThrow(/attesting owner/);
    await expect(as(owner, (tx) => tx.updateTable("subjects").set({ deceased_attested_at: new Date(), deceased_attested_by: other }).where("id", "=", subj).execute()))
      .rejects.toThrow(/attesting owner/);
    await attest(owner, subj);
    await expect(as(owner, (tx) => tx.updateTable("subjects").set({ deceased_attested_at: null, deceased_attested_by: null }).where("id", "=", subj).execute()))
      .rejects.toThrow(/set once/);
    await expect(as(owner, (tx) => tx.updateTable("subjects").set({ lifecycle_state: "ENROLLED" }).where("id", "=", subj).execute()))
      .rejects.toThrow(/cannot enrol/);
  });

  it("refuses a subject seat for a person attested as deceased, and attestation for an enrolled subject", async () => {
    const dead = await newSubject();
    await attest(owner, dead);
    await expect(as(owner, (tx) => tx.insertInto("memberships").values({ workspace_id: ws, account_id: other, subject_id: dead, role: "SUBJECT", granted_by: owner }).execute()))
      .rejects.toThrow(/no subject seat/);
    const living = await newSubject();
    await as(owner, (tx) => tx.insertInto("memberships").values({ workspace_id: ws, account_id: other, subject_id: living, role: "SUBJECT", granted_by: owner }).execute());
    await expect(attest(owner, living)).rejects.toThrow(/speaks for themselves/);
  });

  it("honours the global kill switch", async () => {
    const subj = await newSubject();
    await attest(owner, subj);
    await consent(subj, "posthumous_text");
    await withOwner(async (tx) => {
      await tx.updateTable("feature_flags").set({ enabled: false }).where("flag", "=", "posthumous.owner_activation").execute();
      await sql`savepoint s`.execute(tx);
      await expect(sql`update subjects set lifecycle_state = 'ACTIVE_MEMORIAL' where id = ${subj}`.execute(tx)).rejects.toThrow(/switched off/);
      await sql`rollback to savepoint s`.execute(tx);
      await tx.updateTable("feature_flags").set({ enabled: true }).where("flag", "=", "posthumous.owner_activation").execute();
    });
    await open(owner, subj);
    expect((await row(subj)).lifecycle_state).toBe("ACTIVE_MEMORIAL");
  });
});
