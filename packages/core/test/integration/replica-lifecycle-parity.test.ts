/**
 * Parity between the core replica machine and the authoritative SQL guard (`app.replicas_guard`, 0012).
 * Every (from, to) pair is attempted against the live trigger inside one owner transaction that is rolled back.
 */
import { afterAll, describe, expect, it } from "vitest";
import type { Tx } from "@posthumous/db";
import { MACHINE_CATALOG, isTransitionOk, transition } from "../../src/index";

const testUrl = process.env.NEON_POSTGRES_URL_TEST;
if (!testUrl) throw new Error("NEON_POSTGRES_URL_TEST is required for integration tests");
if (testUrl === process.env.NEON_POSTGRES_URL) throw new Error("integration tests must not target the primary branch");
process.env.NEON_POSTGRES_URL = testUrl;
delete process.env.NEON_POSTGRES_URL_DIRECT;

const { closeDb, sql, withOwner } = await import("@posthumous/db");

const LIVE = ["ELIGIBILITY_PENDING", "PROVISIONING", "VALIDATING", "APPROVED", "ACTIVE"];
const PATHS: Record<string, readonly string[]> = {
  DISABLED: [],
  ELIGIBILITY_PENDING: LIVE.slice(0, 1),
  PROVISIONING: LIVE.slice(0, 2),
  VALIDATING: LIVE.slice(0, 3),
  APPROVED: LIVE.slice(0, 4),
  ACTIVE: LIVE,
  SUSPENDED: [...LIVE, "SUSPENDED"],
  FAILED: [...LIVE.slice(0, 2), "FAILED"],
  DELETING: ["DELETING"],
  DELETED: ["DELETING", "DELETED"],
};

function coreTargets(from: string): Set<string> {
  const out = new Set<string>();
  for (const event of MACHINE_CATALOG.replica.events) {
    const r = transition("replica", from, event, { explicitRetry: true, erasureVerified: true });
    if (isTransitionOk(r)) out.add(r.to);
  }
  return out;
}

class Rollback extends Error {}

async function move(tx: Tx, id: string, from: string, to: string): Promise<void> {
  if (from === "PROVISIONING" && to === "VALIDATING") {
    await sql`update replicas set state = ${to}, opaque_provider_ref = 'parity_ref' where id = ${id}`.execute(tx);
  } else {
    await sql`update replicas set state = ${to} where id = ${id}`.execute(tx);
  }
}

async function sqlAccepts(tx: Tx, ws: string, subject: string, from: string, to: string): Promise<boolean> {
  const r = await sql<{ id: string }>`insert into replicas (workspace_id, subject_id, modality, provider_id, consent_version)
    values (${ws}, ${subject}, 'VOICE', 'parity', 1) returning id`.execute(tx);
  const id = r.rows[0]!.id;
  let at = "DISABLED";
  for (const step of PATHS[from]!) {
    await move(tx, id, at, step);
    at = step;
  }
  await sql`savepoint parity`.execute(tx);
  try {
    await move(tx, id, from, to);
    await sql`release savepoint parity`.execute(tx);
    return true;
  } catch {
    await sql`rollback to savepoint parity`.execute(tx);
    return false;
  }
}

describe("replica lifecycle: core table matches the SQL guard", () => {
  afterAll(() => closeDb());

  it("agrees on every (from, to) pair", async () => {
    const mismatches: string[] = [];
    let checked = 0;
    await withOwner(async (tx) => {
      const actor = (await sql<{ id: string }>`select app.upsert_account('fixture', ${`replica-parity-${Date.now()}`}, null, null) as id`
        .execute(tx)).rows[0]!.id;
      const ws = (await sql<{ id: string }>`insert into workspaces (name) values ('parity fixture') returning id`.execute(tx)).rows[0]!.id;
      const subject = (await sql<{ id: string }>`insert into subjects (workspace_id, display_name, is_fixture)
        values (${ws}, 'parity fixture', true) returning id`.execute(tx)).rows[0]!.id;
      for (const decision of ["PENDING", "VERIFIED", "ACTIVE"]) {
        await sql`insert into consent_events (workspace_id, subject_id, version, purpose, decision, policy_version, actor_account_id)
          values (${ws}, ${subject}, 1, 'voice_replica', ${decision}, 'parity', ${actor})`.execute(tx);
      }
      for (const from of Object.keys(PATHS)) {
        const expected = coreTargets(from);
        for (const to of MACHINE_CATALOG.replica.states) {
          if (to === from) continue;
          const actual = await sqlAccepts(tx, ws, subject, from, to);
          checked++;
          if (actual !== expected.has(to)) mismatches.push(`${from}->${to}: sql=${actual} core=${expected.has(to)}`);
        }
      }
      throw new Rollback();
    }).catch((e) => {
      if (!(e instanceof Rollback)) throw e;
    });
    expect(mismatches).toEqual([]);
    expect(checked).toBe(90);
  }, 600_000);
});
