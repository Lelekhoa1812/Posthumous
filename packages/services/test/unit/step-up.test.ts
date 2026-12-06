import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "@posthumous/db";
import { ServiceError } from "../../src/errors";

/**
 * Named mocks for Wave 11B session-bound step-up unit tests (AGENTS.md Invariant 8).
 * Replaces `@posthumous/db` transaction entrypoints and schema probe so session-binding, cross-session
 * refusal, and unmigrated 0037 fallback are verified deterministically without touching a live database.
 */

const ACCOUNT_ID = "00000000-0000-4000-8000-000000000001";
const CHALLENGE_ID = "00000000-0000-4000-8000-0000000000c1";
const SESSION_A_FP = createHash("sha256").update("session-a-secret-id").digest("hex");
const SESSION_B_FP = createHash("sha256").update("session-b-secret-id").digest("hex");

type MockStepUpGrantRow = {
  account_id: string;
  expires_at: Date;
  session_fingerprint: string | null;
};

type MockStepUpChallengeRow = {
  id: string;
  account_id: string;
  session_fingerprint: string | null;
};

type MockDbState = {
  hasSessionColumns: boolean;
  email: string;
  challenge: MockStepUpChallengeRow | null;
  grants: MockStepUpGrantRow[];
  rawCalls: Array<{ sql: string; values: unknown[] }>;
};

let mockDbState: MockDbState;

function resetMockDbState(): void {
  mockDbState = {
    hasSessionColumns: true,
    email: "steward@example.test",
    challenge: null,
    grants: [],
    rawCalls: [],
  };
}

function makeMockStepUpTx() {
  return {
    _raw: async (strings: TemplateStringsArray, values: unknown[]) => {
      const text = strings.join(" ");
      mockDbState.rawCalls.push({ sql: text, values });
      if (text.includes("app.open_step_up_challenge")) {
        const fp = values.length > 0 ? (values[0] as string | null) : null;
        mockDbState.challenge = { id: CHALLENGE_ID, account_id: ACCOUNT_ID, session_fingerprint: fp };
        return { rows: [{ open_step_up_challenge: new Date(Date.now() + 600_000) }] };
      }
      if (text.includes("app.begin_step_up_attempt")) {
        if (!mockDbState.challenge) return { rows: [] };
        return {
          rows: [
            {
              r_challenge_id: mockDbState.challenge.id,
              r_email: mockDbState.email,
              r_attempts: 1,
              r_locked: false,
            },
          ],
        };
      }
      if (text.includes("app.complete_step_up")) {
        const fp = values.length >= 3 ? (values[2] as string | null) : null;
        const expiresAt = new Date(Date.now() + 900_000);
        mockDbState.grants.push({
          account_id: ACCOUNT_ID,
          expires_at: expiresAt,
          session_fingerprint: mockDbState.challenge?.session_fingerprint ?? fp,
        });
        return { rows: [{ complete_step_up: expiresAt }] };
      }
      return { rows: [] };
    },
    selectFrom(table: string) {
      const filters: Array<[string, string, unknown]> = [];
      const chain: Record<string, unknown> = {
        select: () => chain,
        where: (col: string, op: string, val: unknown) => {
          filters.push([col, op, val]);
          return chain;
        },
        orderBy: () => chain,
        limit: () => chain,
        executeTakeFirst: async () => {
          if (table === "accounts") {
            return { email: mockDbState.email };
          }
          if (table === "step_up_challenges") {
            return mockDbState.challenge ?? undefined;
          }
          if (table === "step_up_grants") {
            const fpFilter = filters.find(([col]) => col === "session_fingerprint");
            const matched = mockDbState.grants.find((g) => {
              if (!fpFilter) return true;
              const [, op, val] = fpFilter;
              if (op === "is" && val === null) return g.session_fingerprint === null;
              if (op === "=") return g.session_fingerprint === val;
              return false;
            });
            return matched ? { expires_at: matched.expires_at } : undefined;
          }
          return undefined;
        },
      };
      return chain;
    },
  };
}

vi.mock("@posthumous/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@posthumous/db")>();
  const mockSql = (strings: TemplateStringsArray, ...values: unknown[]) => ({
    strings,
    values,
    execute: async (tx: { _raw: (s: TemplateStringsArray, v: unknown[]) => Promise<{ rows: unknown[] }> }) =>
      tx._raw(strings, values),
  });
  return {
    ...actual,
    sql: mockSql,
    hasStepUpSessionColumns: async () => mockDbState.hasSessionColumns,
    withActor: async (_actor: { accountId: string }, fn: (tx: unknown) => Promise<unknown>) =>
      fn(makeMockStepUpTx()),
  };
});

const {
  STEP_UP_CODES_PER_WINDOW,
  STEP_UP_CODE_TTL_MINUTES,
  STEP_UP_MAX_ATTEMPTS,
  assertStepUpFresh,
  isStepUpCodeShape,
  requestStepUp,
  setStepUpTestSender,
  stepUpAttemptsLeft,
  verifyStepUp,
} = await import("../../src/step-up");

/** A stand-in for the one query `assertStepUpFresh` runs: filters grants by `session_fingerprint` and records calls. */
function fakeGrantTx(rows: Array<{ expires_at: Date; session_fingerprint?: string | null }>) {
  const calls: string[] = [];
  const filters: Array<[string, string, unknown]> = [];
  const chain = new Proxy(
    {},
    {
      get(_target, prop: string) {
        if (prop === "executeTakeFirst") {
          return async () => {
            const fpFilter = filters.find(([col]) => col === "session_fingerprint");
            const match = rows.find((row) => {
              if (!fpFilter) return true;
              const [, op, val] = fpFilter;
              if (op === "is" && val === null) return (row.session_fingerprint ?? null) === null;
              if (op === "=") return row.session_fingerprint === val;
              return false;
            });
            return match ? { expires_at: match.expires_at } : undefined;
          };
        }
        return (...args: unknown[]) => {
          if (prop === "where") {
            filters.push([String(args[0]), String(args[1]), args[2]]);
          }
          calls.push(`${prop}(${args.map((a) => (typeof a === "string" ? a : a === null ? "null" : "…")).join(",")})`);
          return chain;
        };
      },
    },
  );
  return { tx: { selectFrom: () => chain } as unknown as Tx, calls };
}

beforeEach(() => {
  resetMockDbState();
});

describe("step-up code and attempt rules", () => {
  it("accepts exactly six decimal digits", () => {
    expect(isStepUpCodeShape("000000")).toBe(true);
    expect(isStepUpCodeShape("482913")).toBe(true);
    expect(isStepUpCodeShape("48291")).toBe(false);
    expect(isStepUpCodeShape("4829130")).toBe(false);
    expect(isStepUpCodeShape("48 913")).toBe(false);
    expect(isStepUpCodeShape("48291a")).toBe(false);
  });

  it("counts attempts down from five and never below zero", () => {
    expect(STEP_UP_MAX_ATTEMPTS).toBe(5);
    expect(stepUpAttemptsLeft(0)).toBe(5);
    expect(stepUpAttemptsLeft(4)).toBe(1);
    expect(stepUpAttemptsLeft(5)).toBe(0);
    expect(stepUpAttemptsLeft(9)).toBe(0);
  });

  it("keeps the issuing limits that the database functions enforce", () => {
    expect(STEP_UP_CODES_PER_WINDOW).toBe(3);
    expect(STEP_UP_CODE_TTL_MINUTES).toBe(10);
  });

  it("refuses a malformed code before any database work", async () => {
    await expect(verifyStepUp({ accountId: ACCOUNT_ID }, { code: "12ab56" })).rejects.toThrow();
    await expect(verifyStepUp({ accountId: ACCOUNT_ID }, { code: "123456", extra: 1 })).rejects.toThrow();
  });

  it("refuses a non-64-hex sessionFingerprint so raw session tokens can never reach Postgres", async () => {
    const { tx } = fakeGrantTx([{ expires_at: new Date(Date.now() + 60_000), session_fingerprint: SESSION_A_FP }]);
    await expect(assertStepUpFresh(tx, ACCOUNT_ID, "raw-session-token-not-hashed")).rejects.toMatchObject({
      code: "invalid",
      message: "invalid_session_fingerprint",
    });
  });
});

describe("step-up grant check (session-bound B01.4 and unmigrated fallback)", () => {
  it("passes when the database holds an unexpired unbound grant for a legacy caller without a session id", async () => {
    const { tx, calls } = fakeGrantTx([{ expires_at: new Date(Date.now() + 60_000), session_fingerprint: null }]);
    await expect(assertStepUpFresh(tx, ACCOUNT_ID)).resolves.toBeUndefined();
    expect(calls).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^where\(account_id,=,/),
        "where(session_fingerprint,is,null)",
        "orderBy(verified_at,desc)",
      ]),
    );
  });

  it("requires step_up_required when there is no grant, which covers a grant that has expired", async () => {
    const { tx } = fakeGrantTx([]);
    await expect(assertStepUpFresh(tx, ACCOUNT_ID)).rejects.toMatchObject({ code: "step_up_required" });
    await expect(assertStepUpFresh(tx, ACCOUNT_ID)).rejects.toBeInstanceOf(ServiceError);
  });

  it("allows a Session A grant in Session A and rejects it with step_up_required in Session B", async () => {
    const grantRows = [{ expires_at: new Date(Date.now() + 60_000), session_fingerprint: SESSION_A_FP }];

    const sessionATx = fakeGrantTx(grantRows);
    await expect(assertStepUpFresh(sessionATx.tx, ACCOUNT_ID, SESSION_A_FP)).resolves.toBeUndefined();
    expect(sessionATx.calls).toContain(`where(session_fingerprint,=,${SESSION_A_FP})`);

    const sessionBTx = fakeGrantTx(grantRows);
    await expect(assertStepUpFresh(sessionBTx.tx, ACCOUNT_ID, SESSION_B_FP)).rejects.toMatchObject({
      code: "step_up_required",
      message: "step_up_required",
    });
    expect(sessionBTx.calls).toContain(`where(session_fingerprint,=,${SESSION_B_FP})`);

    // A legacy caller without a session fingerprint must also not match a Session A grant.
    const unboundTx = fakeGrantTx(grantRows);
    await expect(assertStepUpFresh(unboundTx.tx, ACCOUNT_ID)).rejects.toMatchObject({
      code: "step_up_required",
      message: "step_up_required",
    });
  });

  it("falls back cleanly to account-scoped 0037 check when hasStepUpSessionColumns returns false", async () => {
    mockDbState.hasSessionColumns = false;
    const { tx, calls } = fakeGrantTx([{ expires_at: new Date(Date.now() + 60_000), session_fingerprint: SESSION_A_FP }]);

    // Even with Session B's fingerprint, unmigrated 0037 schema does not filter by session_fingerprint (no PG 42703).
    await expect(assertStepUpFresh(tx, ACCOUNT_ID, SESSION_B_FP)).resolves.toBeUndefined();
    expect(calls.some((c) => c.includes("session_fingerprint"))).toBe(false);
  });
});

describe("requestStepUp and verifyStepUp session binding", () => {
  it("binds challenge and grant to Session A and rejects verifying Session A's code from Session B", async () => {
    const mockSendCode = vi.fn(async () => undefined);
    const mockCheckCode = vi.fn(async () => true);
    setStepUpTestSender({ sendCode: mockSendCode, checkCode: mockCheckCode });

    await requestStepUp({ accountId: ACCOUNT_ID, sessionFingerprint: SESSION_A_FP });
    const openCall = mockDbState.rawCalls.find((c) => c.sql.includes("app.open_step_up_challenge"));
    expect(openCall?.values).toEqual([SESSION_A_FP]);
    expect(mockDbState.challenge?.session_fingerprint).toBe(SESSION_A_FP);

    // Session B must be rejected with step_up_required BEFORE burning an attempt or checking the code.
    await expect(
      verifyStepUp({ accountId: ACCOUNT_ID, sessionFingerprint: SESSION_B_FP }, { code: "123456" }),
    ).rejects.toMatchObject({
      code: "step_up_required",
      message: "step_up_required",
    });
    expect(mockCheckCode).not.toHaveBeenCalled();

    // Session A verifies cleanly and records a Session A grant.
    const verified = await verifyStepUp({ accountId: ACCOUNT_ID, sessionFingerprint: SESSION_A_FP }, { code: "123456" });
    expect(new Date(verified.verifiedUntil).getTime()).toBeGreaterThan(Date.now());
    expect(mockCheckCode).toHaveBeenCalledTimes(1);
    const completeCall = mockDbState.rawCalls.find((c) => c.sql.includes("app.complete_step_up"));
    expect(completeCall?.values).toHaveLength(3);
    expect(completeCall?.values[2]).toBe(SESSION_A_FP);
    expect(mockDbState.grants[0]?.session_fingerprint).toBe(SESSION_A_FP);
  });

  it("calls 0-arg open_step_up_challenge and 2-arg complete_step_up when migration 0042 is not applied", async () => {
    mockDbState.hasSessionColumns = false;
    setStepUpTestSender({ sendCode: async () => undefined, checkCode: async () => true });

    await requestStepUp({ accountId: ACCOUNT_ID, sessionFingerprint: SESSION_A_FP });
    const openCall = mockDbState.rawCalls.find((c) => c.sql.includes("app.open_step_up_challenge"));
    expect(openCall?.values).toEqual([]);

    await verifyStepUp({ accountId: ACCOUNT_ID, sessionFingerprint: SESSION_A_FP }, { code: "654321" });
    const completeCall = mockDbState.rawCalls.find((c) => c.sql.includes("app.complete_step_up"));
    expect(completeCall?.values).toHaveLength(2);
  });
});
