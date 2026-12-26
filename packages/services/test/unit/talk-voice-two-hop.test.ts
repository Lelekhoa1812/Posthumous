import { describe, expect, it, vi, beforeEach } from "vitest";

const SESSION = "00000000-0000-4000-8000-0000000000d1";
const SUBJECT = "00000000-0000-4000-8000-0000000000d3";
const VIEWER = "00000000-0000-4000-8000-0000000000d5";

const gate: { state: "open" | "closed" | "unpublished" } = { state: "open" };

const fake: { rows: Record<string, Record<string, unknown>[]> } = { rows: {} };

vi.mock("@posthumous/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@posthumous/db")>();
  const chain = (table: string) => {
    const api = {
      select: () => api,
      where: () => api,
      orderBy: () => api,
      executeTakeFirst: async () => fake.rows[table]?.[0],
      execute: async () => fake.rows[table] ?? [],
    };
    return api;
  };
  const tx = {
    selectFrom: (table: string) => chain(table),
    insertInto: (table: string) => ({
      values: (_values: Record<string, unknown>) => ({
        execute: async () => [],
      }),
    }),
  };
  return { ...actual, withActor: async (_actor: unknown, fn: (t: unknown) => unknown) => fn(tx) };
});

vi.mock("../../src/abac-context", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/abac-context")>();
  return {
    ...actual,
    requireAbac: async () => ({ workspaceId: "ws", policyEpoch: 1 }),
  };
});

vi.mock("../../src/talk", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/talk")>();
  return {
    ...actual,
    loadSession: async () => ({ id: SESSION, subject_id: SUBJECT, snapshot_id: "snap", workspace_id: "ws" }),
    getTalkGate: async () => ({ state: gate.state, subjectId: SUBJECT, displayName: "Mai" }),
  };
});

vi.mock("@posthumous/router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@posthumous/router")>();
  return {
    ...actual,
    routeTwoHop: vi.fn(),
  };
});

vi.mock("@posthumous/answer", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@posthumous/answer")>();
  return {
    ...actual,
    personBlock: vi.fn(),
  };
});

const { routeTwoHop } = await import("@posthumous/router");
const { personBlock } = await import("@posthumous/answer");
const { talkVoiceTwoHop } = await import("../../src/talk-voice-two-hop");

const actor = { accountId: VIEWER, traceId: "trace-1" } as never;

function resolveTwoHopMock(output: Parameters<typeof talkVoiceTwoHop>[2]) {
  return output;
}

function freshState() {
  fake.rows = {};
  gate.state = "open";
  vi.mocked(routeTwoHop).mockReset();
  vi.mocked(personBlock).mockReset();
}

beforeEach(() => {
  freshState();
});

describe("talkVoiceTwoHop: gates", () => {
  it("refuses an unpublished memorial", async () => {
    gate.state = "unpublished";
    await expect(
      talkVoiceTwoHop(actor, { sessionId: SESSION, question: "Who was the card written for, and when were they born?", locale: "en" }, resolveTwoHopMock as never),
    ).rejects.toMatchObject({ message: "talk_unpublished" });
    gate.state = "open";
  });

  it("refuses a closed talk", async () => {
    gate.state = "closed";
    await expect(
      talkVoiceTwoHop(actor, { sessionId: SESSION, question: "Who was the card written for?", locale: "en" }, resolveTwoHopMock as never),
    ).rejects.toMatchObject({ message: "talk_closed" });
  });
});

describe("talkVoiceTwoHop: input validation", () => {
  it("returns a no_person trap for an empty question instead of throwing", async () => {
    const out = await talkVoiceTwoHop(actor, { sessionId: SESSION, question: "", locale: "en" }, resolveTwoHopMock as never);
    expect(out.trap).toMatchObject({ kind: "no_person", part: 0 });
    expect(out.blocked).toBe(false);
    expect(out.finalAnswer).toBeNull();
    expect(routeTwoHop).not.toHaveBeenCalled();
  });
});

describe("talkVoiceTwoHop: wrong-person blocking", () => {
  it("blocks when the subject's own line would serve another named person", async () => {
    vi.mocked(personBlock).mockReturnValue({ kind: "block", reason: "OTHER_PERSON" } as never);

    const out = await talkVoiceTwoHop(
      actor,
      {
        sessionId: SESSION,
        question: "Who was the card written for, and when was that person born?",
        locale: "en",
        subjectName: "Mai",
        namedPersons: ["Anh"],
      },
      resolveTwoHopMock as never,
    );
    expect(out.blocked).toBe(true);
    expect(out.blockReason).toBe("OTHER_PERSON");
    expect(out.trap).toMatchObject({ kind: "wrong_person", part: 0 });
    expect(out.finalAnswer).toBeNull();
    expect(routeTwoHop).not.toHaveBeenCalled();
  });

  it("does not block when personBlock returns pass", async () => {
    vi.mocked(personBlock).mockReturnValue({ kind: "allow", reason: null } as never);
    vi.mocked(routeTwoHop).mockResolvedValue({
      hops: [{ part: 1, unitId: "u1", excerpt: "card", matchedBy: "name", confidence: 0.9 }],
      person: { personId: null, name: null, relationship: null },
      secondQuestion: null,
      finalAnswer: null,
      trap: null,
    } as never);

    const out = await talkVoiceTwoHop(actor, { sessionId: SESSION, question: "Who was the card written for?", locale: "en", subjectName: "Mai" }, resolveTwoHopMock as never);
    expect(out.blocked).toBe(false);
    expect(out.blockReason).toBeNull();
    expect(out.trap).toBeNull();
  });
});

describe("talkVoiceTwoHop: happy path", () => {
  it("surfaces hops, person, second question and final answer", async () => {
    vi.mocked(personBlock).mockReturnValue({ kind: "allow", reason: null } as never);
    vi.mocked(routeTwoHop).mockResolvedValue({
      hops: [
        { part: 1, unitId: "u1", excerpt: "card for Mai", matchedBy: "name", confidence: 0.9 },
        { part: 2, unitId: "u2", excerpt: "born 1940", matchedBy: "dob", confidence: 0.8 },
      ],
      person: { personId: "p1", name: "Mai", relationship: "spouse", confidence: 0.95 },
      secondQuestion: "When was Mai born?",
      finalAnswer: "The card was written for Mai, who was born in 1940.",
      trap: null,
    } as never);

    const out = await talkVoiceTwoHop(
      actor,
      { sessionId: SESSION, question: "Who was the card written for, and when was that person born?", locale: "en", subjectName: "Mai" },
      resolveTwoHopMock as never,
    );

    expect(out.blocked).toBe(false);
    expect(out.trap).toBeNull();
    expect(out.hops).toHaveLength(2);
    expect(out.hops[0]).toMatchObject({ part: 1, unitId: "u1", excerpt: "card for Mai", matchedBy: "name" });
    expect(out.hops[1]).toMatchObject({ part: 2, unitId: "u2", excerpt: "born 1940", matchedBy: "dob" });
    expect(out.person).toMatchObject({ personId: "p1", name: "Mai", relationship: "spouse" });
    expect(out.secondQuestion).toBe("When was Mai born?");
    expect(out.finalAnswer).toBe("The card was written for Mai, who was born in 1940.");
  });
});

describe("talkVoiceTwoHop: router traps", () => {
  it("surfaces a router trap with no final answer", async () => {
    vi.mocked(personBlock).mockReturnValue({ kind: "allow", reason: null } as never);
    vi.mocked(routeTwoHop).mockResolvedValue({
      hops: [],
      person: { personId: null, name: null, relationship: null },
      secondQuestion: null,
      finalAnswer: null,
      trap: { kind: "no_person", reason: "Could not resolve the named person.", part: 1 },
    } as never);

    const out = await talkVoiceTwoHop(actor, { sessionId: SESSION, question: "Who was the card written for?", locale: "en" }, resolveTwoHopMock as never);
    expect(out.trap).toMatchObject({ kind: "no_person", reason: "Could not resolve the named person.", part: 1 });
    expect(out.finalAnswer).toBeNull();
    expect(out.blocked).toBe(false);
  });

  it("wraps a router throw in a no_person trap", async () => {
    vi.mocked(personBlock).mockReturnValue({ kind: "allow", reason: null } as never);
    vi.mocked(routeTwoHop).mockRejectedValue(new Error("index down"));

    const out = await talkVoiceTwoHop(actor, { sessionId: SESSION, question: "Who was the card written for?", locale: "en" }, resolveTwoHopMock as never);
    expect(out.trap).toMatchObject({ kind: "no_person", part: 0 });
    expect(out.trap?.reason).toContain("index down");
    expect(out.finalAnswer).toBeNull();
  });
});

describe("talkVoiceTwoHop: signal and deadline pass-through", () => {
  it("forwards deadlineMs and signal to routeTwoHop", async () => {
    vi.mocked(personBlock).mockReturnValue({ kind: "allow", reason: null } as never);
    vi.mocked(routeTwoHop).mockResolvedValue({
      hops: [],
      person: { personId: null, name: null, relationship: null },
      secondQuestion: null,
      finalAnswer: null,
      trap: null,
    } as never);

    const signal = new AbortController().signal;
    await talkVoiceTwoHop(actor, { sessionId: SESSION, question: "Who was the card written for?", locale: "en", deadlineMs: 500, signal }, resolveTwoHopMock as never);
    expect(routeTwoHop).toHaveBeenCalledTimes(1);
    const [routerInput] = vi.mocked(routeTwoHop).mock.calls[0]!;
    expect(routerInput.deadlineMs).toBe(500);
    expect(routerInput.signal).toBe(signal);
  });
});

