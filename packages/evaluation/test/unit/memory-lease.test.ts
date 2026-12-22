import { describe, expect, it } from "vitest";
import { evalLeases } from "../../src/eval/memory-lease";

describe("memory lease mock (eval only)", () => {
  it("is exclusive until released and renews only for its holder", async () => {
    const store = evalLeases("t", { EVAL_MEMORY_LEASE: "1" } as NodeJS.ProcessEnv);
    const first = await store.acquire("turn-1", 5_000);
    expect(first).not.toBeNull();
    expect(await store.acquire("turn-1", 5_000)).toBeNull();
    expect(await store.renew(first!)).toBe(true);
    expect(await store.renew({ ...first!, token: "other" })).toBe(false);
    expect(await store.release(first!)).toBe(true);
    expect(await store.acquire("turn-1", 5_000)).not.toBeNull();
  });

  it("falls back to the environment store when the switch is off", () => {
    expect(() => evalLeases("t", { EVAL_REDIS_LEASE: "1" } as NodeJS.ProcessEnv)).toThrow(/UPSTASH/);
    // The default never touches the shared Redis.
    expect(evalLeases("t", {} as NodeJS.ProcessEnv)).toBeDefined();
  });
});
