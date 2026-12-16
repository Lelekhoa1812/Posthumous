import { describe, expect, it } from "vitest";
import { markStepDone } from "../../src/ledger";

/** A recording stand-in for the query builder: every call returns the recorder, the terminal call yields a row. */
function recorder(row: unknown) {
  const calls: Array<{ name: string; args: unknown[] }> = [];
  const chain: unknown = new Proxy(() => undefined, {
    get: (_t, name: string) => {
      if (name === "executeTakeFirst") return async () => row;
      return (...args: unknown[]) => {
        calls.push({ name, args });
        return chain;
      };
    },
  });
  return { tx: chain as never, calls };
}

describe("a finished step does not read its output back", () => {
  it("returns only the step index", async () => {
    const { tx, calls } = recorder({ step_idx: 3 });
    expect(await markStepDone(tx, "turn", 3, { big: "x".repeat(1000) })).toBe(true);
    const returning = calls.filter((c) => c.name === "returning");
    expect(returning).toHaveLength(1);
    expect(returning[0]!.args).toEqual(["step_idx"]);
    expect(JSON.stringify(returning)).not.toContain("output_json");
  });

  it("reports false when another worker stored the step first", async () => {
    const { tx } = recorder(undefined);
    expect(await markStepDone(tx, "turn", 3, {})).toBe(false);
  });
});
