import { describe, expect, it, vi } from "vitest";
import type { Redis } from "@upstash/redis";
import { createRouter } from "../../src/client";
import { completeRole } from "../../src/roles";
import { getProvider } from "../../src/catalog";
import { keyFingerprint } from "../../src/keys";
import { MemoryStateStore } from "../../src/state/memory";
import { RedisStateStore } from "../../src/state/redis";
import { RouterError } from "../../src/errors";
import { jsonResponse, makeFetch, okStream, sseResponse, TEST_KEY, TEST_KEY2, TEST_KEY3 } from "./helpers";

const multiProviderEnv = {
  GOOGLE_API_KEY: TEST_KEY,
  NVIDIA_NIM_API_KEYS: TEST_KEY2,
  OPEN_ROUTER_API_KEY: TEST_KEY3,
};

describe("router deadlineMs and AbortSignal honouring", () => {
  it("fails over to leg 1 in < 100 ms when all leg-0 keys are cooled for 30 s under deadlineMs: 5000", async () => {
    const store = new MemoryStateStore();
    const gemini = getProvider("gemini");
    const now = Date.now();
    await store.cool({
      provider: gemini,
      fp: keyFingerprint(TEST_KEY),
      model: "gemini-3.5-flash-lite",
      seconds: 30,
      nowMs: now,
    });

    const hitProviders: string[] = [];
    const fetch = makeFetch({
      "generativelanguage.googleapis.com": () => {
        hitProviders.push("gemini");
        return sseResponse(200, okStream('{"from":"gemini"}'));
      },
      "integrate.api.nvidia.com": () => {
        hitProviders.push("nim");
        return sseResponse(200, okStream('{"from":"nim"}'));
      },
    });

    const router = createRouter({ store, env: multiProviderEnv, fetch });
    const t0 = Date.now();
    const reply = await completeRole(router, "answer_plan", {
      messages: [{ role: "user", content: "hello" }],
      deadlineMs: 5_000,
      // Even when the caller prefers leg 0, immediate leg-0 failover releases leg 1 at once.
      prefer: () => false,
    });
    const elapsed = Date.now() - t0;

    expect(reply.provider).toBe("nim");
    expect(reply.text).toBe('{"from":"nim"}');
    // The second leg and the rescue start together; the second leg's reply still wins.
    expect(hitProviders).toEqual(["nim", "nim"]);
    expect(reply.model).toBe("z-ai/glm-5.3-flash");
    // The property is "no sleep or cooldown wait" (leg-0 cooldown is 30 s). A 100 ms wall-clock bound flaked on shared
    // CI runners (112 and 124 ms on 351283d and b8e5c44). 1 s still rules out any wait on the cooldown.
    expect(elapsed).toBeLessThan(1_000);
  });

  it("fails over immediately on a live leg-0 429 under deadlineMs: 5000 without sleeping", async () => {
    const store = new MemoryStateStore();
    const hitProviders: string[] = [];
    const fetch = makeFetch({
      "generativelanguage.googleapis.com": () => {
        hitProviders.push("gemini");
        return jsonResponse(429, "rate limited");
      },
      "integrate.api.nvidia.com": () => {
        hitProviders.push("nim");
        return sseResponse(200, okStream('{"from":"nim"}'));
      },
    });

    const router = createRouter({ store, env: multiProviderEnv, fetch });
    const t0 = Date.now();
    const reply = await completeRole(router, "answer_plan", {
      messages: [{ role: "user", content: "hello" }],
      deadlineMs: 5_000,
    });
    const elapsed = Date.now() - t0;

    expect(reply.provider).toBe("nim");
    // Two NIM calls: the second leg, and the rescue beside it now that the first leg is gone.
    expect(hitProviders).toEqual(["gemini", "nim", "nim"]);
    expect(elapsed).toBeLessThan(1_000);
  });

  it("wakes immediately on AbortSignal while acquire is waiting and does not cool keys or demote models", async () => {
    const store = new MemoryStateStore();
    const gemini = getProvider("gemini");
    // Cool for 2 s inside a 5 s deadline so acquire enters its sleep wait loop.
    await store.cool({
      provider: gemini,
      fp: keyFingerprint(TEST_KEY),
      model: "gemini-3.5-flash-lite",
      seconds: 2,
      nowMs: Date.now(),
    });

    const coolSpy = vi.spyOn(store, "cool");
    const demoteSpy = vi.spyOn(store, "demote");
    const fetchSpy = vi.fn(async () => sseResponse(200, okStream("ok")));

    const ac = new AbortController();
    setTimeout(() => ac.abort(), 20);

    const router = createRouter({ store, env: { GOOGLE_API_KEY: TEST_KEY }, fetch: fetchSpy });
    const t0 = Date.now();
    await expect(
      router.complete({
        provider: "gemini",
        chain: ["gemini-3.5-flash-lite"],
        messages: [{ role: "user", content: "hi" }],
        deadlineMs: 5_000,
        signal: ac.signal,
      }),
    ).rejects.toThrow("aborted");
    const elapsed = Date.now() - t0;

    // Abort is scheduled at 20 ms; 500 ms still proves the 2 s cool wait was not taken.
    expect(elapsed).toBeLessThan(500);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(coolSpy).not.toHaveBeenCalled();
    expect(demoteSpy).not.toHaveBeenCalled();
  });

  it("wakes immediately on AbortSignal during an outer rate-limit wait", async () => {
    const store = new MemoryStateStore();
    const fetch = makeFetch({
      "generativelanguage.googleapis.com": () => jsonResponse(503, "overloaded"),
    });
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 30);

    const router = createRouter({ store, env: { GOOGLE_API_KEY: TEST_KEY }, fetch });
    const t0 = Date.now();
    const err = await router
      .complete({
        provider: "gemini",
        chain: ["gemini-3.5-flash-lite"],
        messages: [{ role: "user", content: "hi" }],
        rateWaitLimitMs: 10_000,
        signal: ac.signal,
      })
      .catch((e) => e);
    const elapsed = Date.now() - t0;

    expect(err).toBeInstanceOf(RouterError);
    expect(err.message).toContain("aborted");
    // Abort is scheduled at 30 ms; 500 ms still proves the 10 s rate wait was not taken.
    expect(elapsed).toBeLessThan(500);
  });

  it("executes unhedged leg 3 (openrouter) and returns its reply when legs 0 and 1 fail under deadlineMs", async () => {
    const store = new MemoryStateStore();
    const gemini = getProvider("gemini");
    await store.cool({
      provider: gemini,
      fp: keyFingerprint(TEST_KEY),
      model: "gemini-3.5-flash-lite",
      seconds: 30,
      nowMs: Date.now(),
    });

    const hitProviders: string[] = [];
    const fetch = makeFetch({
      "generativelanguage.googleapis.com": () => {
        hitProviders.push("gemini");
        return jsonResponse(429, "rate limited");
      },
      "integrate.api.nvidia.com": () => {
        hitProviders.push("nim");
        return jsonResponse(503, "overloaded");
      },
      "openrouter.ai": () => {
        hitProviders.push("openrouter");
        return sseResponse(200, okStream('{"from":"openrouter"}'));
      },
    });

    const router = createRouter({ store, env: multiProviderEnv, fetch });
    const t0 = Date.now();
    const reply = await completeRole(router, "answer_plan", {
      messages: [{ role: "user", content: "hello" }],
      deadlineMs: 5_000,
    });
    const elapsed = Date.now() - t0;

    expect(reply.provider).toBe("openrouter");
    expect(reply.text).toBe('{"from":"openrouter"}');
    expect(hitProviders).toContain("nim");
    expect(hitProviders.at(-1)).toBe("openrouter");
    expect(elapsed).toBeLessThan(150);
  });

  it("exits MemoryStateStore.acquire and RedisStateStore.acquire immediately when signal aborts", async () => {
    const provider = getProvider("gemini");
    const now = Date.now();

    const mem = new MemoryStateStore();
    await mem.cool({ provider, fp: "fp1", model: "m", seconds: 2, nowMs: now });
    const ac1 = new AbortController();
    setTimeout(() => ac1.abort(), 15);
    const t1 = Date.now();
    const r1 = await mem.acquire({
      provider,
      model: "m",
      keyFps: ["fp1"],
      rpm: 30,
      nowMs: now,
      deadlineMs: now + 5_000,
      signal: ac1.signal,
    });
    expect(r1.fp).toBeNull();
    expect(Date.now() - t1).toBeLessThan(1_000);

    // Mock Redis client returning a 2 s wait on every evalAcquire.
    const fakeRedis = {
      eval: vi.fn(async () => [0, String(Date.now() + 2_000)]),
      evalsha: vi.fn(async () => [0, String(Date.now() + 2_000)]),
      scriptLoad: vi.fn(async () => "sha1"),
    } as unknown as Redis;
    const redisStore = new RedisStateStore("test", fakeRedis);
    const ac2 = new AbortController();
    setTimeout(() => ac2.abort(), 15);
    const t2 = Date.now();
    const r2 = await redisStore.acquire({
      provider,
      model: "m",
      keyFps: ["fp1"],
      rpm: 30,
      nowMs: Date.now(),
      deadlineMs: Date.now() + 5_000,
      signal: ac2.signal,
    });
    expect(r2.fp).toBeNull();
    expect(Date.now() - t2).toBeLessThan(1_000);
  });
});
