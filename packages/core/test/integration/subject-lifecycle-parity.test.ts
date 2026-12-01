/**
 * Parity between the core subject machine and the authoritative SQL guard (`app.subjects_guard`, 0010).
 * Every (from, to) pair is attempted against the live trigger inside one owner transaction that is rolled back.
 * Edges into ACTIVE_MEMORIAL need an approved authority case and are covered by the governance suite.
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

const FROZEN_FROM = "CAPTURING";
const PATHS: Record<string, readonly string[]> = {
  DRAFT: [],
  ENROLLED: ["ENROLLED"],
  CAPTURING: ["ENROLLED", "CAPTURING"],
  REVIEW_READY: ["ENROLLED", "CAPTURING", "REVIEW_READY"],
  SEALED_LIVING: ["ENROLLED", "CAPTURING", "REVIEW_READY", "SEALED_LIVING"],
  ACTIVATION_PENDING: ["ENROLLED", "CAPTURING", "REVIEW_READY", "SEALED_LIVING", "ACTIVATION_PENDING"],
  FROZEN: ["ENROLLED", FROZEN_FROM, "FROZEN"],
  DELETION_PENDING: ["DELETION_PENDING"],
  DELETED: ["DELETION_PENDING", "DELETED"],
};

function coreTargets(from: string): Set<string> {
  const ctx = {
    frozenFromState: from === "FROZEN" ? FROZEN_FROM : null,
    resolutionReviewed: true,
    approvalCount: 2,
    requiredApprovals: 2,
    deathVerified: true,
    publishedSnapshot: true,
    erasureVerified: true,
  };
  const out = new Set<string>();
  for (const event of MACHINE_CATALOG.subject.events) {
    const r = transition("subject", from, event, ctx);
    if (isTransitionOk(r)) out.add(r.to);
  }
  return out;
}

class Rollback extends Error {}

async function sqlAccepts(tx: Tx, ws: string, from: string, to: string): Promise<boolean> {
  const r = await sql<{ id: string }>`insert into subjects (workspace_id, display_name, is_fixture)
    values (${ws}, 'parity fixture', true) returning id`.execute(tx);
  const id = r.rows[0]!.id;
  for (const step of PATHS[from]!) await sql`update subjects set lifecycle_state = ${step} where id = ${id}`.execute(tx);
  await sql`savepoint parity`.execute(tx);
  try {
    await sql`update subjects set lifecycle_state = ${to} where id = ${id}`.execute(tx);
    await sql`release savepoint parity`.execute(tx);
    return true;
  } catch {
    await sql`rollback to savepoint parity`.execute(tx);
    return false;
  }
}

describe("subject lifecycle: core table matches the SQL guard", () => {
  afterAll(() => closeDb());

  it("agrees on every (from, to) pair outside activation", async () => {
    const mismatches: string[] = [];
    let checked = 0;
    await withOwner(async (tx) => {
      const w = await sql<{ id: string }>`insert into workspaces (name) values ('parity fixture') returning id`.execute(tx);
      const ws = w.rows[0]!.id;
      for (const from of Object.keys(PATHS)) {
        const expected = coreTargets(from);
        for (const to of MACHINE_CATALOG.subject.states) {
          if (to === from || to === "ACTIVE_MEMORIAL") continue;
          const actual = await sqlAccepts(tx, ws, from, to);
          checked++;
          if (actual !== expected.has(to)) mismatches.push(`${from}->${to}: sql=${actual} core=${expected.has(to)}`);
        }
      }
      throw new Rollback();
    }).catch((e) => {
      if (!(e instanceof Rollback)) throw e;
    });
    expect(mismatches).toEqual([]);
    expect(checked).toBe(72);
  }, 300_000);
});
