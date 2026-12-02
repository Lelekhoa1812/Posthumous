import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Mock database for the talk gate. The rows per table are set by each test.
 * Every query chain resolves to the rows for its table, so these tests check the decisions the
 * service makes on those rows, not the SQL itself. The SQL is covered by the integration suite.
 */
const fake: { rows: Record<string, Record<string, unknown>[]> } = { rows: {} };

vi.mock("@posthumous/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@posthumous/db")>();
  const chain = (table: string) => {
    const api = {
      select: () => api,
      where: () => api,
      innerJoin: () => api,
      orderBy: () => api,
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

const { getTalkGate, openTalk, viewerContext } = await import("../../src/talk");
const { ServiceError } = await import("../../src/errors");

const ACCOUNT = "00000000-0000-4000-8000-0000000000d1";
const SUBJECT = "00000000-0000-4000-8000-0000000000d2";
const WORKSPACE = "00000000-0000-4000-8000-0000000000d3";
const SNAPSHOT = "00000000-0000-4000-8000-0000000000d4";
const AUDIENCE = "00000000-0000-4000-8000-0000000000d5";
const actor = { accountId: ACCOUNT, traceId: "trace-test" };

function subject(lifecycle_state: string) {
  return {
    id: SUBJECT,
    workspace_id: WORKSPACE,
    display_name: "Fictional Person",
    active_snapshot_id: SNAPSHOT,
    lifecycle_state,
  };
}

const liveGrant = { action: "MEMORIAL_TEXT", revoked_at: null, valid_from: new Date(Date.now() - 60_000), expires_at: null };

describe("talk gate with a mocked database (T3-2)", () => {
  beforeEach(() => {
    fake.rows = {
      snapshots: [{ status: "PUBLISHED" }],
      memberships: [],
      grants: [],
      relationships: [],
    };
  });

  it("closes talk for an owner when the subject is frozen", async () => {
    fake.rows.subjects = [subject("FROZEN")];
    fake.rows.memberships = [{ role: "OWNER" }];
    const gate = await getTalkGate(actor, { subjectId: SUBJECT });
    expect(gate.state).toBe("closed");
  });

  it("refuses to open a session for a listener whose subject is deletion-pending", async () => {
    fake.rows.subjects = [subject("DELETION_PENDING")];
    fake.rows.grants = [liveGrant];
    const gate = await getTalkGate(actor, { subjectId: SUBJECT });
    expect(gate.state).toBe("closed");
    const refused = await openTalk(actor, SUBJECT, { locale: "en" }).catch((err: unknown) => err);
    expect(refused).toBeInstanceOf(ServiceError);
    expect((refused as InstanceType<typeof ServiceError>).message).toBe("talk_closed");
  });

  it("refuses a deleted subject", async () => {
    fake.rows.subjects = [subject("DELETED")];
    fake.rows.memberships = [{ role: "OWNER" }];
    const gate = await getTalkGate(actor, { subjectId: SUBJECT });
    expect(gate.state).toBe("closed");
  });

  it("opens for an active subject with a live listener grant", async () => {
    fake.rows.subjects = [subject("ACTIVE_MEMORIAL")];
    fake.rows.grants = [liveGrant];
    const gate = await getTalkGate(actor, { subjectId: SUBJECT });
    expect(gate.state).toBe("open");
  });
});

describe("viewer context for the answer address rules (P3-1)", () => {
  beforeEach(() => {
    fake.rows = { relationships: [], grants: [] };
  });

  it("passes the relation and the audience when both are unambiguous", async () => {
    fake.rows.relationships = [{ relation: "daughter" }];
    fake.rows.grants = [{ audience_id: AUDIENCE }];
    await expect(viewerContext(actor, SUBJECT)).resolves.toEqual({ relation: "daughter", scope: AUDIENCE });
  });

  it("is unknown (null) when there is no relation and no audience", async () => {
    await expect(viewerContext(actor, SUBJECT)).resolves.toEqual({ relation: null, scope: null });
  });

  it("is null when the listener's relation is ambiguous or a grant is unscoped", async () => {
    fake.rows.relationships = [{ relation: "daughter" }, { relation: "sister" }];
    fake.rows.grants = [{ audience_id: AUDIENCE }, { audience_id: null }];
    await expect(viewerContext(actor, SUBJECT)).resolves.toEqual({ relation: null, scope: null });
  });
});
