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

const run = randomUUID().slice(0, 8);
let owner: string, ws: string, subj: string;
const leases = rt.LeaseStore.fromEnv(`rt:test:${run}:`);
const asOwner: import("../../src/index").Run = (fn) => withActor({ accountId: owner }, fn);

async function newSession() {
  return withActor({ accountId: owner }, (tx) => rt.openSession(tx, {
    workspaceId: ws, subjectId: subj, viewerId: owner, requestedMode: "ARCHIVE", effectiveMode: "ARCHIVE", ttlMinutes: 20,
  }));
}
async function newTurn(sessionId: string, body: unknown = { text: "hello", n: randomUUID() }) {
  return (await withActor({ accountId: owner }, (tx) => rt.acceptTurn(tx, { sessionId, requestId: randomUUID(), body }))).turn;
}
const turnRow = (id: string) => withOwner((tx) => tx.selectFrom("turns").selectAll().where("id", "=", id).executeTakeFirstOrThrow());

beforeAll(async () => {
  await migrate({ log: () => {} });
  owner = await resolveAccount({ issuer: "fixture", sub: `rt-${run}`, email: `rt-${run}@example.test`, name: "rt" });
  ws = await withActor({ accountId: owner }, async (tx) => (await sql<{ id: string }>`select app.create_workspace(${`RT ${run}`}) as id`.execute(tx)).rows[0]!.id);
  subj = await withActor({ accountId: owner }, async (tx) => (await tx.insertInto("subjects")
    .values({ workspace_id: ws, display_name: "Fixture", is_fixture: true }).returning("id").executeTakeFirstOrThrow()).id);
}, 120_000);

afterAll(async () => { await closeDb(); });

describe("turn acceptance", () => {
  it("same request id and body returns the stored turn (test 1)", async () => {
    const s = await newSession();
    const a = await withActor({ accountId: owner }, (tx) => rt.acceptTurn(tx, { sessionId: s.id, requestId: "r1", body: { q: "x", b: 1 } }));
    const b = await withActor({ accountId: owner }, (tx) => rt.acceptTurn(tx, { sessionId: s.id, requestId: "r1", body: { b: 1, q: "x" } }));
    expect(a.replay).toBe(false);
    expect(b.replay).toBe(true);
    expect(b.turn.id).toBe(a.turn.id);
    const n = await withOwner((tx) => tx.selectFrom("turns").select(sql<number>`count(*)`.as("n")).where("session_id", "=", s.id).executeTakeFirstOrThrow());
    expect(Number(n.n)).toBe(1);
  });

  it("same request id with a different body is a conflict and writes nothing (test 2)", async () => {
    const s = await newSession();
    await withActor({ accountId: owner }, (tx) => rt.acceptTurn(tx, { sessionId: s.id, requestId: "r1", body: { q: "x" } }));
    await expect(withActor({ accountId: owner }, (tx) => rt.acceptTurn(tx, { sessionId: s.id, requestId: "r1", body: { q: "y" } })))
      .rejects.toBeInstanceOf(rt.TurnConflict);
  });

  it("allocates increasing seq per session", async () => {
    const s = await newSession();
    const t1 = await newTurn(s.id);
    const t2 = await newTurn(s.id);
    expect([t1.seq, t2.seq]).toEqual([1, 2]);
  });
});

describe("step replay", () => {
  it("runs a step once; replay returns the stored output without calling the model (tests 3, 5)", async () => {
    const s = await newSession();
    const t = await newTurn(s.id);
    const claim = await rt.claimTurn(asOwner, leases, t.id);
    let calls = 0;
    const spec = { stepIdx: 0, task: "plan", idempotent: true, config: { model: "m" } };
    const first = await rt.runStep(asOwner, claim, spec, async () => { calls++; return { plan: ["a"] }; });
    const again = await rt.runStep(asOwner, claim, spec, async () => { calls++; return { plan: ["b"] }; });
    expect(first).toEqual({ plan: ["a"] });
    expect(again).toEqual({ plan: ["a"] });
    expect(calls).toBe(1);
    await leases.release(claim.lease);
  });

  it("a STARTED non-idempotent step becomes OUTCOME_UNKNOWN and is not called again (test 4)", async () => {
    const s = await newSession();
    const t = await newTurn(s.id);
    const claim = await rt.claimTurn(asOwner, leases, t.id);
    const spec = { stepIdx: 0, task: "speak", idempotent: false, config: {} };
    await expect(rt.runStep(asOwner, claim, spec, async () => { throw new Error("process died mid-call"); })).rejects.toThrow("process died");
    let calls = 0;
    await expect(rt.runStep(asOwner, claim, spec, async () => { calls++; return {}; })).rejects.toBeInstanceOf(rt.OutcomeUnknown);
    expect(calls).toBe(0);
    expect((await turnRow(t.id)).state).toBe("OUTCOME_UNKNOWN");
    await leases.release(claim.lease);
  });

  it("replay that asks for a different task at the same index fails (test 6)", async () => {
    const s = await newSession();
    const t = await newTurn(s.id);
    const claim = await rt.claimTurn(asOwner, leases, t.id);
    await rt.runStep(asOwner, claim, { stepIdx: 0, task: "plan", idempotent: true, config: {} }, async () => ({ ok: 1 }));
    await expect(rt.runStep(asOwner, claim, { stepIdx: 0, task: "verify", idempotent: true, config: {} }, async () => ({ ok: 2 })))
      .rejects.toBeInstanceOf(rt.ReplayMismatch);
    await leases.release(claim.lease);
  });

  it("refuses non-JSON step output", async () => {
    const s = await newSession();
    const t = await newTurn(s.id);
    const claim = await rt.claimTurn(asOwner, leases, t.id);
    await expect(rt.runStep(asOwner, claim, { stepIdx: 0, task: "plan", idempotent: true, config: {} }, async () => ({ at: new Date() })))
      .rejects.toBeInstanceOf(rt.NotJsonError);
    await leases.release(claim.lease);
  });
});

describe("leases and fences", () => {
  it("a second worker cannot claim a held turn (test 7)", async () => {
    const s = await newSession();
    const t = await newTurn(s.id);
    const a = await rt.claimTurn(asOwner, leases, t.id);
    await expect(rt.claimTurn(asOwner, leases, t.id)).rejects.toBeInstanceOf(rt.LeaseHeld);
    await leases.release(a.lease);
  });

  it("a worker whose lease expired writes nothing after a new worker claims (tests 8, 9)", async () => {
    const s = await newSession();
    const t = await newTurn(s.id);
    const stale = await rt.claimTurn(asOwner, leases, t.id, 1_000);
    await new Promise((r) => setTimeout(r, 1_300));
    const fresh = await rt.claimTurn(asOwner, leases, t.id);
    expect(fresh.fence).toBe(stale.fence + 1);
    await expect(rt.runStep(asOwner, stale, { stepIdx: 0, task: "plan", idempotent: true, config: {} }, async () => ({ x: 1 })))
      .rejects.toBeInstanceOf(rt.LeaseLost);
    await expect(rt.commitTurn(asOwner, stale, { envelope: {}, responseClass: "ABSTAIN", evidenceManifest: [], events: [{ kind: "verified_utterance", payload: {} }] }))
      .rejects.toBeInstanceOf(rt.LeaseLost);
    const steps = await withOwner((tx) => tx.selectFrom("turn_steps").selectAll().where("turn_id", "=", t.id).execute());
    const events = await withOwner((tx) => tx.selectFrom("session_events").selectAll().where("turn_id", "=", t.id).execute());
    expect(steps).toHaveLength(0);
    expect(events).toHaveLength(0);
    await leases.release(fresh.lease);
  });
});

describe("commit", () => {
  it("commits with per-session event seqs and an outbox row", async () => {
    const s = await newSession();
    const t = await newTurn(s.id);
    const claim = await rt.claimTurn(asOwner, leases, t.id);
    const r = await rt.commitTurn(asOwner, claim, {
      envelope: { sentences: [] }, responseClass: "ABSTAIN", evidenceManifest: [],
      events: [{ kind: "turn.processing", payload: {} }, { kind: "verified_utterance", payload: { text: "I do not know." } }],
      outbox: [{ eventType: "turn.committed", payload: { turn_id: t.id } }],
    });
    expect(r).toEqual({ status: "committed", seqs: [1, 2] });
    const evs = await withActor({ accountId: owner }, (tx) => rt.eventsAfter(tx, s.id, 1));
    expect(evs.map((e) => e.kind)).toEqual(["verified_utterance"]);
    expect((await turnRow(t.id)).state).toBe("COMMITTED");
    await leases.release(claim.lease);
  });

  it("an epoch bump after acceptance blocks delivery (test 13)", async () => {
    const s = await newSession();
    const t = await newTurn(s.id);
    const claim = await rt.claimTurn(asOwner, leases, t.id);
    await withActor({ accountId: owner }, (tx) => sql`select app.bump_policy_epoch(${subj}, 'grant revoked')`.execute(tx));
    const r = await rt.commitTurn(asOwner, claim, { envelope: {}, responseClass: "ANSWER", evidenceManifest: [], events: [{ kind: "verified_utterance", payload: { text: "x" } }] });
    expect(r.status).toBe("stale_epoch");
    expect(await withOwner((tx) => tx.selectFrom("session_events").selectAll().where("turn_id", "=", t.id).execute())).toHaveLength(0);
    expect((await turnRow(t.id)).state).toBe("FAILED");
    await leases.release(claim.lease);
  });

  it("interrupt advances the generation; the in-flight turn cannot deliver (test 15)", async () => {
    const s = await newSession();
    const t = await newTurn(s.id);
    const claim = await rt.claimTurn(asOwner, leases, t.id);
    const gen = await rt.interruptSession(asOwner, s.id);
    expect(gen).toBe(t.generation_id + 1);
    const r = await rt.commitTurn(asOwner, claim, { envelope: {}, responseClass: "ANSWER", evidenceManifest: [], events: [{ kind: "verified_utterance", payload: { text: "late" } }] });
    expect(r.status).toBe("cancelled");
    await leases.release(claim.lease);
  });

  it("a stale generation without a cancel flag is still refused", async () => {
    const s = await newSession();
    const t = await newTurn(s.id);
    const claim = await rt.claimTurn(asOwner, leases, t.id);
    await withOwner((tx) => tx.updateTable("sessions").set({ generation_id: sql`generation_id + 1` }).where("id", "=", s.id).execute());
    const r = await rt.commitTurn(asOwner, claim, { envelope: {}, responseClass: "ANSWER", evidenceManifest: [], events: [] });
    expect(r.status).toBe("stale_generation");
    await leases.release(claim.lease);
  });
});

describe("cancel", () => {
  it("cancels immediately when no worker holds the turn (test 11)", async () => {
    const s = await newSession();
    const t = await newTurn(s.id);
    expect(await rt.cancelTurn(asOwner, leases, t.id)).toBe("cancelled");
    expect((await turnRow(t.id)).state).toBe("CANCELLED");
  });

  it("flags a held turn; the holder stops at its next step (test 10)", async () => {
    const s = await newSession();
    const t = await newTurn(s.id);
    const claim = await rt.claimTurn(asOwner, leases, t.id);
    expect(await rt.cancelTurn(asOwner, leases, t.id)).toBe("cancelling");
    let calls = 0;
    await expect(rt.runStep(asOwner, claim, { stepIdx: 0, task: "plan", idempotent: true, config: {} }, async () => { calls++; return {}; }))
      .rejects.toBeInstanceOf(rt.TurnCancelled);
    expect(calls).toBe(0);
    await leases.release(claim.lease);
  });
});

describe("turns while Redis refuses every command", () => {
  /** Named test double: Upstash once its monthly quota is spent. */
  const refuse = async () => { throw new Error("ERR max requests limit exceeded"); };
  const down = new rt.LeaseStore({ set: refuse, eval: refuse } as never, "down:");
  const step = { stepIdx: 1, task: "plan", idempotent: true, config: { v: 1 } };

  it("claims, runs and commits on the Postgres fence alone", async () => {
    const s = await newSession();
    const t = await newTurn(s.id);
    const claim = await rt.claimTurn(asOwner, down, t.id);
    expect(await rt.runStep(asOwner, claim, step, async () => ({ ok: true }))).toEqual({ ok: true });
    const done = await rt.commitTurn(asOwner, claim, { envelope: {}, responseClass: "ANSWER", evidenceManifest: [], events: [{ kind: "answer", payload: {} }] });
    expect(done.status).toBe("committed");
    await expect(down.release(claim.lease)).resolves.toBe(true);
  });

  it("refuses a second worker while the first one's step is recent", async () => {
    const s = await newSession();
    const t = await newTurn(s.id);
    const claim = await rt.claimTurn(asOwner, down, t.id);
    await rt.runStep(asOwner, claim, step, async () => ({ ok: true }));
    await expect(rt.claimTurn(asOwner, down, t.id)).rejects.toBeInstanceOf(rt.LeaseHeld);
    expect(Number((await turnRow(t.id)).fence)).toBe(claim.fence);
  });

  it("lets a new worker take a turn whose last step is old, and the old one can write nothing", async () => {
    const s = await newSession();
    const t = await newTurn(s.id);
    const old = await rt.claimTurn(asOwner, down, t.id);
    await rt.runStep(asOwner, old, step, async () => ({ ok: true }));
    await withOwner((tx) => tx.updateTable("turn_steps")
      .set({ started_at: new Date(Date.now() - 120_000), finished_at: new Date(Date.now() - 120_000) }).where("turn_id", "=", t.id).execute());
    const next = await rt.claimTurn(asOwner, down, t.id);
    expect(next.fence).toBe(old.fence + 1);
    await expect(rt.runStep(asOwner, old, { ...step, stepIdx: 2 }, async () => ({}))).rejects.toBeInstanceOf(rt.LeaseLost);
  });

  it("flags a running turn for cancelling, and closes one nobody is working on", async () => {
    const s = await newSession();
    const running = await newTurn(s.id);
    const claim = await rt.claimTurn(asOwner, down, running.id);
    await rt.runStep(asOwner, claim, step, async () => ({ ok: true }));
    expect(await rt.cancelTurn(asOwner, down, running.id)).toBe("cancelling");
    await expect(rt.runStep(asOwner, claim, { ...step, stepIdx: 2 }, async () => ({}))).rejects.toBeInstanceOf(rt.TurnCancelled);
    const idle = await newTurn(s.id);
    expect(await rt.cancelTurn(asOwner, down, idle.id)).toBe("cancelled");
    expect((await turnRow(idle.id)).state).toBe("CANCELLED");
  });
});
