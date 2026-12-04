import { describe, expect, it } from "vitest";
import { MemoryStateStore } from "../../src/state/memory";
import { getProvider } from "../../src/catalog";

describe("spec §5.1 pacing", () => {
  it("spec-5.1-44: pacing waits when rpm exceeded", async () => {
    const store = new MemoryStateStore();
    const provider = getProvider("nim");
    const fps = ["fp1"];
    const rpm = 2;
    const t0 = 1_000_000;
    await store.acquire({ provider, model: "m", keyFps: fps, rpm, nowMs: t0, deadlineMs: t0 + 120_000 });
    await store.release({ provider, fp: "fp1" });
    await store.acquire({ provider, model: "m", keyFps: fps, rpm, nowMs: t0 + 1, deadlineMs: t0 + 120_000 });
    await store.release({ provider, fp: "fp1" });
    const third = await store.acquire({
      provider,
      model: "m",
      keyFps: fps,
      rpm,
      nowMs: t0 + 2,
      deadlineMs: t0 + 5,
    });
    expect(third.fp).toBeNull();
    expect(third.readyAtMs).toBeGreaterThan(t0 + 2);
  });

  it("spec-5.1-59: shared_quota pacing shared window", async () => {
    const store = new MemoryStateStore();
    const provider = getProvider("openrouter");
    const fps = ["a", "b"];
    const rpm = 2;
    const t0 = 2_000_000;
    const a1 = await store.acquire({ provider, model: "m", keyFps: fps, rpm, nowMs: t0, deadlineMs: t0 + 60_000, sharedPaceId: "openrouter" });
    await store.release({ provider, fp: a1.fp! });
    const a2 = await store.acquire({ provider, model: "m", keyFps: fps, rpm, nowMs: t0 + 1, deadlineMs: t0 + 60_000, sharedPaceId: "openrouter" });
    await store.release({ provider, fp: a2.fp! });
    const a3 = await store.acquire({ provider, model: "m", keyFps: fps, rpm, nowMs: t0 + 2, deadlineMs: t0 + 5, sharedPaceId: "openrouter" });
    expect(a3.fp).toBeNull();
  });

  it("spec-5.1-61: shared_quota 429 cools all keys", async () => {
    const store = new MemoryStateStore();
    const provider = getProvider("openrouter");
    const now = Date.now();
    await store.cool({ provider, fp: "a", model: "m", seconds: 30, nowMs: now, allFps: ["a", "b"] });
    const again = await store.acquire({
      provider,
      model: "m",
      keyFps: ["a", "b"],
      rpm: 20,
      nowMs: now + 1,
      deadlineMs: now + 100,
    });
    expect(again.fp).toBeNull();
  });
});
describe("refused keys are ignored for longer each time", () => {
  it("escalates 10 min, 30 min, then an hour, and skips the key meanwhile", async () => {
    const store = new MemoryStateStore();
    const provider = getProvider("nim");
    const t0 = 5_000_000;
    const out = async (fp: string, now: number) =>
      (await store.acquire({ provider, model: "m", keyFps: [fp, "good"], rpm: 1000, nowMs: now, deadlineMs: now + 1000 })).fp;
    const seen: number[] = [];
    let now = t0;
    for (let i = 0; i < 4; i++) {
      await store.retire({ provider, fp: "dead", nowMs: now });
      // Walk forward until the dead key is offered again.
      let waited = 0;
      while (true) {
        const got = await out("dead", now + waited);
        if (got) await store.release({ provider, fp: got });
        if (got === "dead") break;
        waited += 60_000;
      }
      seen.push(waited / 60_000);
      now += waited;
    }
    expect(seen).toEqual([10, 30, 60, 60]);
  });
});
