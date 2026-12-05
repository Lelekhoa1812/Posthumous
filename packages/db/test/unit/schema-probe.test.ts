import { afterEach, describe, expect, it, vi } from "vitest";
import { hasContextHeaderColumns, resetSchemaProbeCache, type Tx } from "../../src/index";

function makeFakeTx(count: number) {
  const executeQuery = vi.fn(async () => ({ rows: [{ count }] }));
  const tx = {
    getExecutor: () => ({
      transformQuery: (node: unknown) => node,
      compileQuery: (node: unknown) => ({ sql: "", parameters: [], query: node }),
      executeQuery,
    }),
  } as unknown as Tx;
  return { tx, executeQuery };
}

describe("hasContextHeaderColumns", () => {
  afterEach(() => {
    resetSchemaProbeCache();
    vi.useRealTimers();
  });

  it("returns false when columns are absent on an unmigrated database and caches briefly", async () => {
    vi.useFakeTimers();
    const { tx, executeQuery } = makeFakeTx(0);

    expect(await hasContextHeaderColumns(tx)).toBe(false);
    expect(await hasContextHeaderColumns(tx)).toBe(false);
    expect(executeQuery).toHaveBeenCalledTimes(1);

    // After the short absent TTL expires, it re-probes so applying migration 0039 takes effect cleanly.
    vi.advanceTimersByTime(31_000);
    const { tx: migratedTx, executeQuery: migratedExec } = makeFakeTx(2);
    expect(await hasContextHeaderColumns(migratedTx)).toBe(true);
    expect(migratedExec).toHaveBeenCalledTimes(1);
  });

  it("requires both segments and retrieval_units columns to be present", async () => {
    const { tx: partialTx } = makeFakeTx(1);
    expect(await hasContextHeaderColumns(partialTx)).toBe(false);

    resetSchemaProbeCache();
    const { tx: fullTx, executeQuery } = makeFakeTx(2);
    expect(await hasContextHeaderColumns(fullTx)).toBe(true);
    expect(await hasContextHeaderColumns(fullTx)).toBe(true);
    expect(executeQuery).toHaveBeenCalledTimes(1);
  });
});
