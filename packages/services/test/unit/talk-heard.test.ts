import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Barge-in report on a talk turn (T4). The database is a fake whose rows per table are set by each test. The answer
 * engine is stubbed, so the test sees only what the service passes into runTurn. The "immediately previous turn"
 * check reads the newest other turn of the session, which the fake returns first.
 */
const fake: { rows: Record<string, Record<string, unknown>[]> } = { rows: {} };
const calls = vi.hoisted(() => ({ turn: [] as Record<string, unknown>[] }));

vi.mock("@posthumous/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@posthumous/db")>();
  const chain = (table: string) => {
    const api = {
      select: () => api,
      where: () => api,
      innerJoin: () => api,
      orderBy: () => api,
      limit: () => api,
      executeTakeFirst: async () => fake.rows[table]?.[0],
      execute: async () => fake.rows[table] ?? [],
    };
    return api;
  };
  const tx = { selectFrom: (table: string) => chain(table) };
  return {
    ...actual,
    withActor: async (_actor: unknown, fn: (t: unknown) => unknown) => fn(tx),
  };
});

vi.mock("@posthumous/answer", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@posthumous/answer")>();
  return {
    ...actual,
    runTurn: async (_deps: unknown, input: Record<string, unknown>) => {
      calls.turn.push(input);
      return {
        envelope: {
          turnId: "00000000-0000-4000-8000-000000000050",
          snapshotId: "00000000-0000-4000-8000-0000000000e4",
          policyEpoch: 3,
          mode: "MEMORIAL_TEXT",
          disclosure: "AI_REPRESENTATION",
          outcome: "ANSWER",
          utterances: [{ text: "Line one.", kind: "DIRECT", claimIds: [], evidence: [] }],
        },
        route: { kind: "MEMORIAL" },
        timings: {},
        suggestions: [],
        lines: undefined,
        cancelled: false,
        models: {},
      };
    },
  };
});

const { configureTalkRuntimeForTests, runTalkTurn } = await import("../../src/talk");

const ACCOUNT = "00000000-0000-4000-8000-0000000000e1";
const SUBJECT = "00000000-0000-4000-8000-0000000000e2";
const WORKSPACE = "00000000-0000-4000-8000-0000000000e3";
const SNAPSHOT = "00000000-0000-4000-8000-0000000000e4";
const SESSION = "00000000-0000-4000-8000-0000000000e5";
const REQUEST = "00000000-0000-4000-8000-0000000001aa";
const PREVIOUS = "00000000-0000-4000-8000-0000000001bb";
const OTHER = "00000000-0000-4000-8000-0000000001cc";
const actor = { accountId: ACCOUNT, traceId: "trace-test" };

const heard = { turnRequestId: PREVIOUS, lastFullLineIndex: 0, cutLineIndex: 1 };
const turn = { requestId: REQUEST, text: "And then what happened?", locale: "en" as const };

function liveSession() {
  return {
    id: SESSION,
    subject_id: SUBJECT,
    snapshot_id: SNAPSHOT,
    workspace_id: WORKSPACE,
    state: "ACTIVE",
    expires_at: new Date(Date.now() + 10 * 60_000),
    policy_epoch: "3",
    viewer_id: ACCOUNT,
  };
}

function previousTurn(requestId: string, state = "COMMITTED") {
  return { id: "00000000-0000-4000-8000-0000000002bb", request_id: requestId, state, seq: 1, speech: null, input_text: "Earlier?", output_envelope: null };
}

describe("barge-in report on a talk turn (T4)", () => {
  beforeEach(() => {
    calls.turn = [];
    configureTalkRuntimeForTests({ router: {} as never, leases: {} as never });
    fake.rows = {
      sessions: [liveSession()],
      subjects: [{ id: SUBJECT, workspace_id: WORKSPACE, display_name: "Fictional Person", active_snapshot_id: SNAPSHOT, lifecycle_state: "ACTIVE_MEMORIAL", policy_epoch: "3", locale: "en" }],
      snapshots: [{ status: "PUBLISHED" }],
      memberships: [],
      grants: [{ action: "MEMORIAL_TEXT", revoked_at: null, valid_from: new Date(Date.now() - 60_000), expires_at: null }],
      relationships: [],
      turns: [previousTurn(PREVIOUS)],
    };
  });

  it("passes the report from the immediately previous committed turn through to the answer engine", async () => {
    await runTalkTurn(actor, SESSION, { ...turn, heard });
    expect(calls.turn).toHaveLength(1);
    expect(calls.turn[0]!.heard).toEqual(heard);
  });

  it("ignores a report that names a turn other than the previous one", async () => {
    fake.rows.turns = [previousTurn(OTHER)];
    await runTalkTurn(actor, SESSION, { ...turn, heard });
    expect(calls.turn[0]).not.toHaveProperty("heard");
  });

  it("ignores a report whose named turn is not the newest other turn of the session", async () => {
    fake.rows.turns = [previousTurn(OTHER), previousTurn(PREVIOUS)];
    await runTalkTurn(actor, SESSION, { ...turn, heard });
    expect(calls.turn[0]).not.toHaveProperty("heard");
  });

  it("ignores a report naming a previous turn that was not committed", async () => {
    fake.rows.turns = [previousTurn(PREVIOUS, "PROCESSING")];
    await runTalkTurn(actor, SESSION, { ...turn, heard });
    expect(calls.turn[0]).not.toHaveProperty("heard");
  });

  it("passes nothing when the turn carries no report", async () => {
    await runTalkTurn(actor, SESSION, turn);
    expect(calls.turn[0]).not.toHaveProperty("heard");
  });

  it("rejects a report that is not in line order before any answer is made", async () => {
    await expect(runTalkTurn(actor, SESSION, { ...turn, heard: { turnRequestId: PREVIOUS, lastFullLineIndex: 2, cutLineIndex: 2 } })).rejects.toThrow();
    expect(calls.turn).toHaveLength(0);
  });
});
