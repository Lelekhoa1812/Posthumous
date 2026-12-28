import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Mock database for restoring a talk room (C10). Rows per table are set by each test, and every query chain
 * resolves to the rows for its table. The tests check the decisions the service makes on those rows. The SQL
 * (RLS, ordering, the limit) is covered by the integration suite. The limit is recorded so the cap can be asserted.
 */
const fake: { rows: Record<string, Record<string, unknown>[]>; limit: number | null; failTable: string | null } = {
  rows: {},
  limit: null,
  failTable: null,
};

vi.mock("@posthumous/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@posthumous/db")>();
  const chain = (table: string) => {
    const api = {
      select: () => api,
      where: () => api,
      innerJoin: () => api,
      orderBy: () => api,
      limit: (n: number) => {
        fake.limit = n;
        return api;
      },
      executeTakeFirst: async () => {
        if (fake.failTable === table) throw new Error("db down");
        return fake.rows[table]?.[0];
      },
      execute: async () => {
        if (fake.failTable === table) throw new Error("db down");
        return fake.rows[table] ?? [];
      },
    };
    return api;
  };
  const tx = { selectFrom: (table: string) => chain(table) };
  return {
    ...actual,
    withActor: async (_actor: unknown, fn: (t: unknown) => unknown) => fn(tx),
  };
});

const { openTalk, restoreTalkSession, restoreTalkTurns } = await import("../../src/talk");
const { TALK_RESTORE_LIMIT } = await import("@posthumous/contracts");

const ACCOUNT = "00000000-0000-4000-8000-0000000000e1";
const SUBJECT = "00000000-0000-4000-8000-0000000000e2";
const WORKSPACE = "00000000-0000-4000-8000-0000000000e3";
const SNAPSHOT = "00000000-0000-4000-8000-0000000000e4";
const SESSION = "00000000-0000-4000-8000-0000000000e5";
const UNIT = "00000000-0000-4000-8000-0000000000e6";
const actor = { accountId: ACCOUNT, traceId: "trace-test" };

const liveGrant = { action: "MEMORIAL_TEXT", revoked_at: null, valid_from: new Date(Date.now() - 60_000), expires_at: null };

function turnRequestId(n: number): string {
  return `00000000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`;
}

function turnId(n: number): string {
  return `00000000-0000-4000-8000-0000000002${String(n).padStart(2, "0")}`;
}

/** A committed turn row as the turns table holds it: the packed envelope, the question and the stored plan. */
function committedTurn(n: number, question: string) {
  return {
    id: turnId(n),
    request_id: turnRequestId(n),
    input_text: question,
    seq: n,
    speech: null,
    output_envelope: {
      envelope: {
        turnId: turnId(n),
        snapshotId: SNAPSHOT,
        policyEpoch: 3,
        mode: "MEMORIAL_TEXT",
        disclosure: "AI_REPRESENTATION",
        outcome: "ANSWER",
        utterances: [{ text: `Answer ${n}.`, kind: "DIRECT", claimIds: [], evidence: [] }],
      },
      suggestions: [{ text: "Tell me more.", unitId: UNIT }],
    },
  };
}

function liveSession(overrides: Record<string, unknown> = {}) {
  return {
    id: SESSION,
    subject_id: SUBJECT,
    snapshot_id: SNAPSHOT,
    workspace_id: WORKSPACE,
    state: "ACTIVE",
    expires_at: new Date(Date.now() + 10 * 60_000),
    policy_epoch: "3",
    viewer_id: ACCOUNT,
    ...overrides,
  };
}

function subjectRow(overrides: Record<string, unknown> = {}) {
  return {
    id: SUBJECT,
    workspace_id: WORKSPACE,
    display_name: "Fictional Person",
    active_snapshot_id: SNAPSHOT,
    lifecycle_state: "ACTIVE_MEMORIAL",
    policy_epoch: "3",
    ...overrides,
  };
}

describe("restoring a talk room after a reload (C10)", () => {
  beforeEach(() => {
    fake.limit = null;
    fake.failTable = null;
    fake.rows = {
      sessions: [liveSession()],
      subjects: [subjectRow()],
      snapshots: [{ status: "PUBLISHED" }],
      memberships: [],
      grants: [liveGrant],
      relationships: [],
      // The database returns newest first; the service restores oldest first.
      turns: [committedTurn(3, "What about the market?"), committedTurn(2, "Who ran the stall?"), committedTurn(1, "Hello?")],
    };
  });

  it("returns the committed turns oldest first, with the question, request id and view", async () => {
    const turns = await restoreTalkTurns(actor, SESSION);
    expect(turns.map((item) => item.asked)).toEqual(["Hello?", "Who ran the stall?", "What about the market?"]);
    expect(turns.map((item) => item.requestId)).toEqual([turnRequestId(1), turnRequestId(2), turnRequestId(3)]);
    expect(turns[0]!.view).toMatchObject({
      turnId: turnId(1),
      outcome: "ANSWER",
      disclosure: "AI_REPRESENTATION",
      safety: "NONE",
      lines: [{ text: "Answer 1.", kind: "DIRECT", voice: "TEXT_ONLY", sources: [] }],
      suggestions: [],
    });
  });

  it("restores lines as text only, since a stored speech plan is absent and nothing auto-plays", async () => {
    const turns = await restoreTalkTurns(actor, SESSION);
    for (const item of turns) {
      for (const line of item.view.lines) expect(line.voice).toBe("TEXT_ONLY");
    }
  });

  it("caps the read at the restore limit", async () => {
    await restoreTalkTurns(actor, SESSION);
    expect(fake.limit).toBe(50);
    expect(TALK_RESTORE_LIMIT).toBe(50);
  });

  it("skips a turn whose stored envelope does not read back", async () => {
    fake.rows.turns = [committedTurn(2, "Good question?"), { ...committedTurn(1, "Broken?"), output_envelope: { nope: true } }];
    const turns = await restoreTalkTurns(actor, SESSION);
    expect(turns.map((item) => item.asked)).toEqual(["Good question?"]);
  });

  it("returns nothing when the session policy epoch is stale", async () => {
    fake.rows.sessions = [liveSession({ policy_epoch: "2" })];
    expect(await restoreTalkTurns(actor, SESSION)).toEqual([]);
  });

  it("returns nothing when the session is closed", async () => {
    fake.rows.sessions = [liveSession({ state: "CLOSED" })];
    expect(await restoreTalkTurns(actor, SESSION)).toEqual([]);
  });

  it("returns nothing when the session has expired", async () => {
    fake.rows.sessions = [liveSession({ expires_at: new Date(Date.now() - 1_000) })];
    expect(await restoreTalkTurns(actor, SESSION)).toEqual([]);
  });

  it("reports that an expired session can no longer restore", async () => {
    fake.rows.sessions = [liveSession({ expires_at: new Date(Date.now() - 1_000) })];
    expect(await restoreTalkSession(actor, SESSION)).toEqual({ turns: [], restorable: false });
  });

  it("reports that an open session with no committed turns can still restore", async () => {
    fake.rows.turns = [];
    expect(await restoreTalkSession(actor, SESSION)).toEqual({ turns: [], restorable: true });
  });

  it("returns nothing when the session is on a snapshot that is no longer live", async () => {
    fake.rows.subjects = [subjectRow({ active_snapshot_id: "00000000-0000-4000-8000-0000000000f9" })];
    expect(await restoreTalkTurns(actor, SESSION)).toEqual([]);
  });

  it("returns nothing when the listener's gate is closed", async () => {
    fake.rows.subjects = [subjectRow({ lifecycle_state: "FROZEN" })];
    expect(await restoreTalkTurns(actor, SESSION)).toEqual([]);
  });

  it("returns nothing when no session row is visible to the viewer (ownership is enforced by RLS, see integration)", async () => {
    fake.rows.sessions = [];
    expect(await restoreTalkTurns(actor, SESSION)).toEqual([]);
  });

  it("returns no turns from the open response when restoring fails, and the session still opens", async () => {
    fake.failTable = "turns";
    const opened = await openTalk(actor, SUBJECT, { locale: "en" });
    expect(opened.sessionId).toBe(SESSION);
    expect(opened.turns).toEqual([]);
  });

  it("carries the restored turns in the open response for a reused session", async () => {
    const opened = await openTalk(actor, SUBJECT, { locale: "en" });
    expect(opened.sessionId).toBe(SESSION);
    expect(opened.turns.map((item) => item.asked)).toEqual(["Hello?", "Who ran the stall?", "What about the market?"]);
  });

  it("carries a prior rating on the restored turn that was rated", async () => {
    fake.rows.turn_feedback = [{ turn_id: turnId(1), rating: "HELPFUL", session_id: SESSION }];
    const turns = await restoreTalkTurns(actor, SESSION);
    expect(turns[0]?.rating).toBe("HELPFUL");
    expect(turns[1]?.rating).toBeUndefined();
  });
});
