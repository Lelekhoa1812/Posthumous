import { describe, expect, it } from "vitest";
import {
  STEP_UP_CODES_PER_WINDOW,
  STEP_UP_CODE_TTL_MINUTES,
  STEP_UP_MAX_ATTEMPTS,
  assertStepUpFresh,
  isStepUpCodeShape,
  stepUpAttemptsLeft,
  verifyStepUp,
} from "../../src/step-up";
import { ServiceError } from "../../src/errors";
import type { Tx } from "@posthumous/db";

/** A stand-in for the one query `assertStepUpFresh` runs: it returns the rows it is given and records the filters. */
function fakeTx(rows: Array<{ expires_at: Date }>) {
  const calls: string[] = [];
  const chain = new Proxy(
    {},
    {
      get(_target, prop: string) {
        if (prop === "executeTakeFirst") return async () => rows[0];
        return (...args: unknown[]) => {
          calls.push(`${prop}(${args.map((a) => (typeof a === "string" ? a : "…")).join(",")})`);
          return chain;
        };
      },
    },
  );
  return { tx: { selectFrom: () => chain } as unknown as Tx, calls };
}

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
    await expect(verifyStepUp({ accountId: "00000000-0000-4000-8000-000000000001" }, { code: "12ab56" })).rejects.toThrow();
    await expect(verifyStepUp({ accountId: "00000000-0000-4000-8000-000000000001" }, { code: "123456", extra: 1 })).rejects.toThrow();
  });
});

describe("step-up grant check", () => {
  const accountId = "00000000-0000-4000-8000-000000000001";

  it("passes when the database holds an unexpired grant for the account", async () => {
    const { tx, calls } = fakeTx([{ expires_at: new Date(Date.now() + 60_000) }]);
    await expect(assertStepUpFresh(tx, accountId)).resolves.toBeUndefined();
    expect(calls).toEqual(expect.arrayContaining([expect.stringMatching(/^where\(account_id,=,/), "orderBy(verified_at,desc)"]));
  });

  it("requires step_up_required when there is no grant, which covers a grant that has expired", async () => {
    const { tx } = fakeTx([]);
    await expect(assertStepUpFresh(tx, accountId)).rejects.toMatchObject({ code: "step_up_required" });
    await expect(assertStepUpFresh(tx, accountId)).rejects.toBeInstanceOf(ServiceError);
  });
});
