import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const testUrl = process.env.NEON_POSTGRES_URL_TEST;
if (!testUrl) throw new Error("NEON_POSTGRES_URL_TEST is required for integration tests");
if (testUrl === process.env.NEON_POSTGRES_URL) throw new Error("integration tests must not target the primary branch");
process.env.NEON_POSTGRES_URL = testUrl;
delete process.env.NEON_POSTGRES_URL_DIRECT;

const { closeDb, resolveAccount, sql, withActor, withOwner } = await import("@posthumous/db");
const { migrate } = await import("@posthumous/db/migrate");
const rt = await import("../../src/index");

type Run = import("../../src/index").Run;
const run = randomUUID().slice(0, 8);
const leases = rt.LeaseStore.fromEnv(`rt:test:${run}:`);
let owner: string, ws: string, subj: string;
const as = (accountId: string): Run => (fn) => withActor({ accountId }, fn);
const ident = (n: string) => ({ issuer: "fixture", sub: `rv-${run}-${n}`, email: `${n}-${run}@example.test`, name: n });
const verified = { envelope: { text: "ok" }, responseClass: "ANSWER" as const, evidenceManifest: [],
  events: [{ kind: "verified_utterance", payload: { text: "ok" } }] };

/** A fresh viewer with membership + MEMORIAL_TEXT grant, an open session and a claimed turn with one finished step. */
async function viewerMidTurn() {
  const viewer = await resolveAccount(ident(`v-${randomUUID().slice(0, 6)}`));
  const grantId = await withActor({ accountId: owner }, async (tx) => {
    await tx.insertInto("memberships").values({ workspace_id: ws, account_id: viewer, subject_id: subj, role: "VIEWER", granted_by: owner }).execute();
    return (await tx.insertInto("grants").values({ workspace_id: ws, subject_id: subj, grantee_account_id: viewer, action: "MEMORIAL_TEXT", granted_by: owner })
      .returning("id").executeTakeFirstOrThrow()).id;
  });
  const session = await withActor({ accountId: viewer }, (tx) => rt.openSession(tx, {
    workspaceId: ws, subjectId: subj, viewerId: viewer, requestedMode: "MEMORIAL_TEXT", effectiveMode: "MEMORIAL_TEXT", ttlMinutes: 20 }));
  const turn = (await withActor({ accountId: viewer }, (tx) => rt.acceptTurn(tx, { sessionId: session.id, requestId: randomUUID(), body: { q: "hi" } }))).turn;
  const claim = await rt.claimTurn(as(viewer), leases, turn.id);
  await rt.runStep(as(viewer), claim, { stepIdx: 0, task: "plan", idempotent: true, config: {} }, async () => ({ ok: true }));
  return { viewer, grantId, session, turn, claim };
}
const eventsFor = (turnId: string) => withOwner((tx) => tx.selectFrom("session_events").select("seq").where("turn_id", "=", turnId).execute());
const turnRow = (id: string) => withOwner((tx) => tx.selectFrom("turns").selectAll().where("id", "=", id).executeTakeFirstOrThrow());
const sessionRow = (id: string) => withOwner((tx) => tx.selectFrom("sessions").selectAll().where("id", "=", id).executeTakeFirstOrThrow());

beforeAll(async () => {
  await migrate({ log: () => {} });
  owner = await resolveAccount(ident("owner"));
  ws = await withActor({ accountId: owner }, async (tx) => (await sql<{ id: string }>`select app.create_workspace(${`RV ${run}`}) as id`.execute(tx)).rows[0]!.id);
  subj = await withActor({ accountId: owner }, async (tx) => (await tx.insertInto("subjects")
    .values({ workspace_id: ws, display_name: "Fixture", is_fixture: true }).returning("id").executeTakeFirstOrThrow()).id);
}, 120_000);

afterAll(async () => { await closeDb(); });

describe("revocation during a turn (BUILD.md §3 epoch, §12 revoke race)", () => {
  it("grant revoke suspends the session and the commit delivers nothing", async () => {
    const t = await viewerMidTurn();
    await withActor({ accountId: owner }, (tx) => tx.updateTable("grants").set({ revoked_at: new Date() }).where("id", "=", t.grantId).execute());
    expect((await sessionRow(t.session.id)).state).toBe("SUSPENDED");
    expect(await rt.commitTurn(as(t.viewer), t.claim, verified)).toEqual({ status: "cancelled" });
    expect(await eventsFor(t.turn.id)).toHaveLength(0);
    await expect(withActor({ accountId: t.viewer }, (tx) => rt.acceptTurn(tx, { sessionId: t.session.id, requestId: randomUUID(), body: {} })))
      .rejects.toBeInstanceOf(rt.SessionUnavailable);
  });

  it("membership revoke makes the turn invisible; commit raises AccessRevoked and writes nothing", async () => {
    const t = await viewerMidTurn();
    await withActor({ accountId: owner }, (tx) => tx.updateTable("memberships").set({ status: "REVOKED" })
      .where("account_id", "=", t.viewer).where("workspace_id", "=", ws).execute());
    await expect(rt.commitTurn(as(t.viewer), t.claim, verified)).rejects.toBeInstanceOf(rt.AccessRevoked);
    const row = await turnRow(t.turn.id);
    expect(row.state).toBe("PROCESSING");
    expect(row.cancel_requested).toBe(true);
    expect(await eventsFor(t.turn.id)).toHaveLength(0);
  });

  it("any authority change bumps the epoch, so an in-flight commit fails closed", async () => {
    const t = await viewerMidTurn();
    const aud = await withActor({ accountId: owner }, async (tx) => (await tx.insertInto("audiences")
      .values({ workspace_id: ws, subject_id: subj, name: `a-${randomUUID().slice(0, 6)}` }).returning("id").executeTakeFirstOrThrow()).id);
    await withActor({ accountId: owner }, (tx) => tx.insertInto("audience_members").values({ audience_id: aud, workspace_id: ws, account_id: t.viewer }).execute());
    expect(await rt.commitTurn(as(t.viewer), t.claim, verified)).toEqual({ status: "stale_epoch" });
    expect(await eventsFor(t.turn.id)).toHaveLength(0);
  });

  it("audience revoke suspends the member's sessions", async () => {
    const aud = await withActor({ accountId: owner }, async (tx) => (await tx.insertInto("audiences")
      .values({ workspace_id: ws, subject_id: subj, name: `r-${randomUUID().slice(0, 6)}` }).returning("id").executeTakeFirstOrThrow()).id);
    const t = await viewerMidTurn();
    await withActor({ accountId: owner }, (tx) => tx.insertInto("audience_members").values({ audience_id: aud, workspace_id: ws, account_id: t.viewer }).execute());
    await withActor({ accountId: owner }, (tx) => tx.updateTable("audience_members").set({ revoked_at: new Date() })
      .where("audience_id", "=", aud).where("account_id", "=", t.viewer).execute());
    expect((await sessionRow(t.session.id)).state).toBe("SUSPENDED");
    expect(await rt.commitTurn(as(t.viewer), t.claim, verified)).toEqual({ status: "cancelled" });
  });

  it("subject freeze cancels in-flight turns of every viewer", async () => {
    const a = await viewerMidTurn();
    const b = await viewerMidTurn();
    await withActor({ accountId: owner }, (tx) => tx.updateTable("subjects").set({ lifecycle_state: "FROZEN" }).where("id", "=", subj).execute());
    expect(await rt.commitTurn(as(a.viewer), a.claim, verified)).toEqual({ status: "cancelled" });
    expect(await rt.commitTurn(as(b.viewer), b.claim, verified)).toEqual({ status: "cancelled" });
    await withActor({ accountId: owner }, (tx) => tx.updateTable("subjects").set({ lifecycle_state: "DRAFT" }).where("id", "=", subj).execute());
    expect((await withOwner((tx) => tx.selectFrom("subjects").select(["lifecycle_state", "frozen_from_state"]).where("id", "=", subj).executeTakeFirstOrThrow())))
      .toEqual({ lifecycle_state: "DRAFT", frozen_from_state: null });
  });

  it("concurrent commit and revoke never deliver after the revocation (5 races)", async () => {
    for (let i = 0; i < 5; i++) {
      const t = await viewerMidTurn();
      const [commit, revoke] = await Promise.allSettled([
        rt.commitTurn(as(t.viewer), t.claim, verified),
        withActor({ accountId: owner }, (tx) => tx.updateTable("grants").set({ revoked_at: new Date() }).where("id", "=", t.grantId).execute()),
      ]);
      expect(revoke.status).toBe("fulfilled");
      const row = await turnRow(t.turn.id);
      const events = await eventsFor(t.turn.id);
      if (commit.status === "fulfilled" && commit.value.status === "committed") {
        // Commit won the share lock: its epoch predates the revocation's bump.
        const now = await withOwner((tx) => tx.selectFrom("subjects").select("policy_epoch").where("id", "=", subj).executeTakeFirstOrThrow());
        expect(Number(row.policy_epoch)).toBeLessThan(Number(now.policy_epoch));
        expect(events).toHaveLength(1);
      } else {
        expect(row.state).not.toBe("COMMITTED");
        expect(events).toHaveLength(0);
      }
    }
  }, 300_000);
});
