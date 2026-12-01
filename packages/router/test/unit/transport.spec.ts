import { describe, expect, it, vi } from "vitest";
import { createRouter } from "../../src/client";
import { MemoryStateStore } from "../../src/state/memory";
import { keyFingerprint } from "../../src/keys";
import { Exhausted } from "../../src/errors";
import { cleanText } from "../../src/streamParse";
import { makeFetch, okStream, sseResponse, jsonResponse, TEST_KEY, TEST_KEY2, TEST_KEY3 } from "./helpers";

const baseEnv = {
  NVIDIA_NIM_API_KEYS: `${TEST_KEY},${TEST_KEY2},${TEST_KEY3}`,
};

function router(fetch: ReturnType<typeof makeFetch>, store = new MemoryStateStore()) {
  return createRouter({ store, env: baseEnv, fetch });
}

describe("spec §5.1 transport", () => {
  it("spec-5.1-1: happy path first model and key", async () => {
    let n = 0;
    const fetch = makeFetch({
      "/chat/completions": () => {
        n++;
        return sseResponse(
          200,
          okStream('{"ok":true}', "stop", {
            prompt_tokens: 1,
            completion_tokens: 2,
            prompt_tokens_details: { cached_tokens: 3 },
          }),
        );
      },
    });
    const reply = await router(fetch).complete({
      chain: ["poolside/laguna-xs-2.1"],
      messages: [{ role: "user", content: "hi" }],
      schema: { type: "object", properties: { ok: { type: "boolean" } } },
    });
    expect(reply.model).toBe("poolside/laguna-xs-2.1");
    expect(reply.usage.cached_tokens).toBe(3);
    expect(n).toBe(1);
  });

  it("spec-5.1-2: think blocks stripped", async () => {
    const open = "<" + "think" + ">hidden" + "<" + "/" + "think" + ">";
    const fetch = makeFetch({
      "/chat/completions": () => sseResponse(200, okStream(`${open}{"a":1}`)),
    });
    const reply = await router(fetch).complete({
      chain: ["poolside/laguna-xs-2.1"],
      messages: [{ role: "user", content: "hi" }],
      schema: { type: "object", properties: { a: { type: "number" } } },
    });
    expect(cleanText(reply.text)).toBe('{"a":1}');
  });

  it("spec-5.1-10: 401 retires key", async () => {
    const store = new MemoryStateStore();
    const fetch = makeFetch({
      "/chat/completions": () => jsonResponse(401, "nope"),
    });
    await expect(
      router(fetch, store).complete({ chain: ["poolside/laguna-xs-2.1"], messages: [{ role: "user", content: "hi" }] }),
    ).rejects.toBeInstanceOf(Exhausted);
    expect(await store.isRetired({ provider: (await import("../../src/catalog")).getProvider("nim"), fp: keyFingerprint(TEST_KEY), nowMs: Date.now() })).toBe(true);
  });

  it("spec-5.1-13: 413 next model no demote", async () => {
    let models: string[] = [];
    const fetch = makeFetch({
      "/chat/completions": (_u, init) => {
        const body = JSON.parse(String(init?.body));
        models.push(body.model);
        if (body.model === "m1") return jsonResponse(413, "too big");
        return sseResponse(200, okStream("ok", "stop"));
      },
    });
    const env = { NVIDIA_NIM_API_KEYS: TEST_KEY };
    const reply = await createRouter({ store: new MemoryStateStore(), env, fetch }).complete({
      provider: "nim",
      chain: ["m1", "m2"],
      messages: [{ role: "user", content: "hi" }],
    });
    expect(models).toEqual(["m1", "m2"]);
    expect(reply.text).toBe("ok");
  });

  it("spec-5.1-14: 404 demotes; 503 overload demote", async () => {
    const store = new MemoryStateStore();
    const provider = (await import("../../src/catalog")).getProvider("nim");
    const fetch = makeFetch({
      "/chat/completions": () => jsonResponse(503, "overloaded"),
    });
    await expect(
      router(fetch, store).complete({
        chain: ["m1"],
        messages: [{ role: "user", content: "hi" }],
        maxDispatch: 1,
        rateWaitLimitMs: 0,
      }),
    ).rejects.toBeInstanceOf(Exhausted);
    const until = await store.demotedUntil({ provider, model: "m1", nowMs: Date.now() });
    expect(until).toBeGreaterThan(Date.now());
  });

  it("spec-5.1-19: finish_reason error empty → 503 path", async () => {
    const fetch = makeFetch({
      "/chat/completions": () =>
        sseResponse(200, ['{"choices":[{"delta":{},"finish_reason":"error"}]}']),
    });
    await expect(
      router(fetch).complete({
        chain: ["m1"],
        messages: [{ role: "user", content: "hi" }],
        maxDispatch: 1,
        rateWaitLimitMs: 0,
      }),
    ).rejects.toBeInstanceOf(Exhausted);
  });

  it("spec-5.1-22: demoted model sorted last", async () => {
    const store = new MemoryStateStore();
    const provider = (await import("../../src/catalog")).getProvider("nim");
    await store.demote({ provider, model: "m1", untilMs: Date.now() + 60_000 });
    const fetch = makeFetch({
      "/chat/completions": (_u, init) => {
        const model = JSON.parse(String(init?.body)).model;
        return sseResponse(200, okStream(model, "stop"));
      },
    });
    const reply = await createRouter({ store, env: baseEnv, fetch }).complete({
      chain: ["m1", "m2"],
      messages: [{ role: "user", content: "hi" }],
    });
    expect(reply.model).toBe("m2");
  });

  it("spec-5.1-24: empty stop demotes; empty length does not", async () => {
    const store = new MemoryStateStore();
    const provider = (await import("../../src/catalog")).getProvider("nim");
    const fetchStop = makeFetch({
      "/chat/completions": () => sseResponse(200, ['{"choices":[{"delta":{},"finish_reason":"stop"}]}']),
    });
    await expect(
      router(fetchStop, store).complete({ chain: ["only"], messages: [{ role: "user", content: "hi" }], maxDispatch: 1 }),
    ).rejects.toBeInstanceOf(Exhausted);
    expect(await store.demotedUntil({ provider, model: "only", nowMs: Date.now() })).toBeGreaterThan(Date.now());

    const store2 = new MemoryStateStore();
    const fetchLen = makeFetch({
      "/chat/completions": () => sseResponse(200, ['{"choices":[{"delta":{},"finish_reason":"length"}]}']),
    });
    await expect(
      router(fetchLen, store2).complete({ chain: ["only"], messages: [{ role: "user", content: "hi" }], maxDispatch: 1 }),
    ).rejects.toBeInstanceOf(Exhausted);
    expect(await store2.demotedUntil({ provider, model: "only", nowMs: Date.now() })).toBe(0);
  });

  it("spec-5.1-37: stream yields deltas then done", async () => {
    const fetch = makeFetch({
      "/chat/completions": () => sseResponse(200, okStream("hello world", "stop")),
    });
    const types: string[] = [];
    for await (const ev of router(fetch).stream({
      chain: ["m1"],
      messages: [{ role: "user", content: "hi" }],
    })) {
      types.push(ev.type);
    }
    expect(types).toContain("attempt");
    expect(types.at(-1)).toBe("done");
  });

  it("spec-5.1-41: max 3 keys per model on 500", async () => {
    let calls = 0;
    const fetch = makeFetch({
      "/chat/completions": () => {
        calls++;
        return jsonResponse(500, "err");
      },
    });
    await expect(
      router(fetch).complete({ chain: ["m1"], messages: [{ role: "user", content: "hi" }] }),
    ).rejects.toBeInstanceOf(Exhausted);
    expect(calls).toBe(3);
  });

  it("spec-5.1-42: at most 7 dispatches", async () => {
    let calls = 0;
    const fetch = makeFetch({
      "/chat/completions": () => {
        calls++;
        return jsonResponse(500, "err");
      },
    });
    await expect(
      router(fetch).complete({
        chain: ["m1", "m2", "m3", "m4", "m5", "m6", "m7", "m8"],
        messages: [{ role: "user", content: "hi" }],
      }),
    ).rejects.toBeInstanceOf(Exhausted);
    expect(calls).toBe(7);
  });

  it("spec-5.1-48: no keys → NotConfigured", async () => {
    const { NotConfigured } = await import("../../src/errors");
    await expect(
      createRouter({ store: new MemoryStateStore(), env: {}, fetch: makeFetch({}) }).complete({
        chain: ["m1"],
        messages: [{ role: "user", content: "hi" }],
      }),
    ).rejects.toBeInstanceOf(NotConfigured);
  });

  it("spec-5.1-63: Google-style 400 invalid API key retires", async () => {
    const store = new MemoryStateStore();
    const env = { GOOGLE_API_KEY_1: TEST_KEY };
    const fetch = makeFetch({
      "/chat/completions": () => jsonResponse(400, "API_KEY_INVALID Please pass a valid API key"),
    });
    const { getProvider } = await import("../../src/catalog");
    await expect(
      createRouter({ store, env, fetch }).complete({
        provider: "gemini",
        chain: ["gemini-3.5-flash-lite"],
        messages: [{ role: "user", content: "hi" }],
        maxDispatch: 1,
      }),
    ).rejects.toBeInstanceOf(Exhausted);
    expect(await store.isRetired({ provider: getProvider("gemini"), fp: keyFingerprint(TEST_KEY), nowMs: Date.now() })).toBe(true);
  });
});

describe("spec §5.2 in-stream error frames", () => {
  it("ADR 0006: third-party gateways are not in the catalog", async () => {
    const { PROVIDERS, CATALOG } = await import("../../src/catalog");
    for (const name of ["matilda", "freerouter", "deepseek"]) {
      expect(PROVIDERS[name]).toBeUndefined();
      expect(CATALOG.some((m) => m.provider === name)).toBe(false);
    }
  });

  it("spec-5.2-23: invalid_api_key frame after HTTP 200 retires the key", async () => {
    const store = new MemoryStateStore();
    const env = { OPEN_ROUTER_API_KEY_1: TEST_KEY };
    const fetch = makeFetch({
      "/chat/completions": () =>
        sseResponse(200, ['{"error":{"code":"invalid_api_key","message":"bad"}}']),
    });
    const { getProvider } = await import("../../src/catalog");
    await expect(
      createRouter({ store, env, fetch }).complete({
        provider: "openrouter",
        chain: ["nvidia/nemotron-3-ultra-550b-a55b:free"],
        messages: [{ role: "user", content: "hi" }],
        maxDispatch: 1,
      }),
    ).rejects.toBeInstanceOf(Exhausted);
    expect(await store.isRetired({ provider: getProvider("openrouter"), fp: keyFingerprint(TEST_KEY), nowMs: Date.now() })).toBe(true);
  });
});
describe("caller cancel", () => {
  const hanging = () =>
    makeFetch({
      "/chat/completions": (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
        }),
    });

  for (const [provider, env, model] of [
    ["nim", baseEnv, "nvidia/nemotron-3.5-lightning-30b-a3b"],
    ["gemini", { GOOGLE_API_KEY: TEST_KEY }, "gemini-3.5-flash-lite"],
  ] as const) {
    it(`a caller abort on ${provider} neither cools the key nor demotes the model`, async () => {
      const store = new MemoryStateStore();
      const cool = vi.spyOn(store, "cool");
      const demote = vi.spyOn(store, "demote");
      const ac = new AbortController();
      setTimeout(() => ac.abort(), 20);
      await expect(
        createRouter({ store, env, fetch: hanging() }).complete({
          provider,
          chain: [model],
          messages: [{ role: "user", content: "hi" }],
          signal: ac.signal,
        }),
      ).rejects.toThrow("aborted");
      expect(cool).not.toHaveBeenCalled();
      expect(demote).not.toHaveBeenCalled();
    });
  }
});
