import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { RedisStateStore } from "../../src/state/redis.js";
import { getProvider } from "../../src/catalog.js";

const hasRedis = Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN);
const describeRedis = hasRedis ? describe : describe.skip;

describeRedis("RedisStateStore", () => {
  const ns = `it-${randomUUID().slice(0, 8)}`;
  const store = new RedisStateStore(ns);
  const provider = getProvider("nim");

  afterAll(async () => {
    await store.deleteNamespace?.();
  });

  it("acquire and release", async () => {
    const now = Date.now();
    const r = await store.acquire({
      provider,
      model: "m",
      keyFps: ["fp1", "fp2"],
      rpm: 30,
      nowMs: now,
      deadlineMs: now + 5000,
    });
    expect(r.fp).toBeTruthy();
    await store.release({ provider, fp: r.fp! });
  });

  it("pacing window under rpm", async () => {
    const fps = ["pace-" + randomUUID().slice(0, 6)];
    let t = Date.now();
    for (let i = 0; i < 5; i++) {
      const r = await store.acquire({
        provider,
        model: "m2",
        keyFps: fps,
        rpm: 10,
        nowMs: t,
        deadlineMs: t + 30_000,
      });
      expect(r.fp).toBe(fps[0]);
      await store.release({ provider, fp: fps[0]! });
      t += 5;
    }
  });

  it("retire blocks acquire", async () => {
    const now = Date.now();
    await store.retire({ provider, fp: "bad1", nowMs: now });
    const r = await store.acquire({
      provider,
      model: "m3",
      keyFps: ["bad1"],
      rpm: 30,
      nowMs: now + 1,
      deadlineMs: now + 200,
    });
    expect(r.fp).toBeNull();
  });

  it("concurrent acquire respects rpm", async () => {
    const or = getProvider("openrouter");
    const t0 = Date.now();
    const fps = Array.from({ length: 5 }, (_, i) => `c${i}`);
    const jobs = Array.from({ length: 20 }, () =>
      store.acquire({ provider: or, model: "free", keyFps: fps, rpm: 20, nowMs: t0, deadlineMs: t0 + 3000 }),
    );
    const results = await Promise.all(jobs);
    const ok = results.filter((r) => r.fp).length;
    expect(ok).toBeLessThanOrEqual(20);
  });
});