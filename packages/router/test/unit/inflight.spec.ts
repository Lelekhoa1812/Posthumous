import { describe, expect, it } from "vitest";
import { createRouter } from "../../src/client";
import { Exhausted } from "../../src/errors";
import { ACQUIRE_LUA } from "../../src/state/lua";
import { MemoryStateStore } from "../../src/state/memory";
import type { RouterStateStore } from "../../src/state/types";
import { TEST_KEY, makeFetch, sseResponse } from "./helpers";

function makeCountingStore() {
  const inner = new MemoryStateStore();
  let acquires = 0;
  let releases = 0;
  const inflightByFp = new Map<string, number>();

  const store: RouterStateStore = {
    namespace: inner.namespace,
    async acquire(params) {
      const res = await inner.acquire(params);
      if (res.fp) {
        acquires += 1;
        inflightByFp.set(res.fp, (inflightByFp.get(res.fp) ?? 0) + 1);
      }
      return res;
    },
    async release(params) {
      releases += 1;
      inflightByFp.set(params.fp, (inflightByFp.get(params.fp) ?? 0) - 1);
      await inner.release(params);
    },
    cool: (p) => inner.cool(p),
    retire: (p) => inner.retire(p),
    demote: (p) => inner.demote(p),
    demotedUntil: (p) => inner.demotedUntil(p),
    overloadDuration: (p) => inner.overloadDuration(p),
    clearOverload: (p) => inner.clearOverload(p),
    isRetired: (p) => inner.isRetired(p),
  };

  return {
    store,
    get acquires() {
      return acquires;
    },
    get releases() {
      return releases;
    },
    inflightByFp,
  };
}

describe("router inflight lease accounting & Lua RPM uniqueness", () => {
  it("does not double-decrement inflight on reuseFp schema-repair retries", async () => {
    const tracked = makeCountingStore();
    let calls = 0;
    const fetch = makeFetch({
      "/chat/completions": () => {
        calls += 1;
        if (calls === 1) {
          return sseResponse(200, [JSON.stringify({ choices: [{ delta: { content: "not valid json" }, finish_reason: "stop" }] })]);
        }
        return sseResponse(200, [JSON.stringify({ choices: [{ delta: { content: '{"ok":true}' }, finish_reason: "stop" }] })]);
      },
    });
    const router = createRouter({
      store: tracked.store,
      env: { NVIDIA_NIM_API_KEYS: TEST_KEY },
      fetch,
    });

    const reply = await router.complete({
      chain: ["meta/llama-3.1-8b-instruct"],
      messages: [{ role: "user", content: "say ok" }],
      schema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] },
    });

    expect(calls).toBe(2);
    expect(reply.json).toEqual({ ok: true });
    expect(tracked.acquires).toBe(1);
    expect(tracked.releases).toBe(1);
    for (const v of tracked.inflightByFp.values()) expect(v).toBe(0);
  });

  it("releases inflight in finally when checkpoint throws during attempt loop", async () => {
    const tracked = makeCountingStore();
    let calls = 0;
    const fetch = makeFetch({
      "/chat/completions": () => {
        calls += 1;
        return sseResponse(200, [JSON.stringify({ choices: [{ delta: { content: "bad json" }, finish_reason: "stop" }] })]);
      },
    });
    const router = createRouter({
      store: tracked.store,
      env: { NVIDIA_NIM_API_KEYS: TEST_KEY },
      fetch,
    });

    let cpCalls = 0;
    await expect(
      router.complete({
        chain: ["meta/llama-3.1-8b-instruct"],
        messages: [{ role: "user", content: "hi" }],
        schema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] },
        checkpoint: () => {
          cpCalls += 1;
          if (cpCalls >= 2) throw new Exhausted("cancelled at checkpoint");
        },
      }),
    ).rejects.toBeInstanceOf(Exhausted);

    expect(calls).toBe(1);
    expect(tracked.acquires).toBe(1);
    expect(tracked.releases).toBe(1);
    for (const v of tracked.inflightByFp.values()) expect(v).toBe(0);
  });

  it("uses an INCR sequence counter in ACQUIRE_LUA ZSET members to prevent same-ms RPM collisions", () => {
    expect(ACQUIRE_LUA).toContain("redis.call('INCR', seq_key)");
    expect(ACQUIRE_LUA).toContain("now .. ':' .. best_fp .. ':' .. seq");
  });
});
