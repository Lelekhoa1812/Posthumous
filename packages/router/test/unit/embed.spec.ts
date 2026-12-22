import { describe, expect, it, vi } from "vitest";
import { embed, rerank } from "../../src/embed";
import { MemoryStateStore } from "../../src/state/memory";
import { Exhausted, NotConfigured, RouterError, SchemaViolation } from "../../src/errors";
import { keyFingerprint } from "../../src/keys";
import { jsonResponse, makeFetch, TEST_KEY, TEST_KEY2 } from "./helpers";

const env = { NVIDIA_NIM_API_KEYS: `${TEST_KEY},${TEST_KEY2}` };

function vec(dim: number, tag = 0.1): number[] {
  return Array.from({ length: dim }, (_, i) => tag + i * 0.001);
}

function embedBody(init?: RequestInit) {
  const body = JSON.parse(String(init?.body)) as { input: string[] };
  return body;
}

describe("embed", () => {
  it("preserves input order across batches", async () => {
    const calls: string[][] = [];
    const fetch = makeFetch({
      "/embeddings": (_u, init) => {
        const body = embedBody(init);
        calls.push(body.input);
        const data = body.input.map((s, i) => ({ embedding: vec(2048, i + calls.length * 0.1) }));
        return jsonResponse(200, JSON.stringify({ data }));
      },
    });
    const inputs = Array.from({ length: 35 }, (_, i) => `text-${i}`);
    const out = await embed(
      { store: new MemoryStateStore(), env, fetch },
      { modelId: "nim-nemotron-3.5-embed-1b-2048", inputs, inputType: "passage", maxBatchSize: 32 },
    );
    expect(calls).toHaveLength(2);
    expect(calls[0]).toHaveLength(32);
    expect(calls[1]).toHaveLength(3);
    expect(out.vectors).toHaveLength(35);
    for (const row of out.vectors) {
      expect(row).toHaveLength(2048);
    }
  });

  it("throws SchemaViolation on dimension mismatch", async () => {
    const fetch = makeFetch({
      "/embeddings": () =>
        jsonResponse(200, JSON.stringify({ data: [{ embedding: vec(1024) }] })),
    });
    await expect(
      embed({ store: new MemoryStateStore(), env, fetch }, {
        modelId: "nim-nemotron-3.5-embed-1b-2048",
        inputs: ["a"],
        inputType: "query",
      }),
    ).rejects.toBeInstanceOf(SchemaViolation);
  });

  it("429 cools key and next key succeeds", async () => {
    const store = new MemoryStateStore();
    const seen: string[] = [];
    let n = 0;
    const fetch = makeFetch({
      "/embeddings": (_u, init) => {
        const auth = String(init?.headers && (init.headers as Record<string, string>).authorization);
        const key = auth.replace("Bearer ", "");
        seen.push(keyFingerprint(key));
        n++;
        if (n === 1) return jsonResponse(429, "rate limited");
        return jsonResponse(200, JSON.stringify({ data: [{ embedding: vec(2048) }] }));
      },
    });
    const out = await embed({ store, env, fetch }, {
      modelId: "nim-nemotron-3.5-embed-1b-2048",
      inputs: ["hi"],
      inputType: "passage",
    });
    expect(out.vectors).toHaveLength(1);
    expect(seen).toHaveLength(2);
    expect(seen[0]).not.toBe(seen[1]);
  });

  it("treats deadlineMs as a relative duration budget and executes a real attempt (P0-1)", async () => {
    let calls = 0;
    const fetch = makeFetch({
      "/embeddings": () => {
        calls += 1;
        return jsonResponse(200, JSON.stringify({ data: [{ embedding: vec(2048) }] }));
      },
    });
    const out = await embed(
      { store: new MemoryStateStore(), env, fetch },
      {
        modelId: "nim-nemotron-3.5-embed-1b-2048",
        inputs: ["hello"],
        inputType: "query",
        deadlineMs: 400,
      },
    );
    expect(calls).toBe(1);
    expect(out.vectors).toHaveLength(1);
    expect(out.vectors[0]).toHaveLength(2048);
  });

  it("throws Exhausted immediately when relative deadlineMs is 0", async () => {
    const fetch = makeFetch({
      "/embeddings": () => jsonResponse(200, JSON.stringify({ data: [{ embedding: vec(2048) }] })),
    });
    await expect(
      embed({ store: new MemoryStateStore(), env, fetch }, {
        modelId: "nim-nemotron-3.5-embed-1b-2048",
        inputs: ["a"],
        inputType: "passage",
        deadlineMs: 0,
      }),
    ).rejects.toBeInstanceOf(Exhausted);
  });

  it("aborts immediately while waiting in acquireKey sleep when signal fires", async () => {
    const store = new MemoryStateStore();
    const ac = new AbortController();
    // Cool both keys for 200ms (within the 5000ms deadline) so acquireKey enters sleep().
    const now = Date.now();
    const { getProvider } = await import("../../src/catalog");
    const provider = getProvider("nim");
    await store.cool({
      provider,
      fp: keyFingerprint(TEST_KEY),
      model: "nvidia/nemotron-3.5-embed-1b",
      seconds: 0.5,
      nowMs: now,
    });
    await store.cool({
      provider,
      fp: keyFingerprint(TEST_KEY2),
      model: "nvidia/nemotron-3.5-embed-1b",
      seconds: 0.5,
      nowMs: now,
    });
    const fetch = makeFetch({
      "/embeddings": () => jsonResponse(200, JSON.stringify({ data: [{ embedding: vec(2048) }] })),
    });
    const started = Date.now();
    setTimeout(() => ac.abort(), 15);
    await expect(
      embed({ store, env, fetch }, {
        modelId: "nim-nemotron-3.5-embed-1b-2048",
        inputs: ["a"],
        inputType: "query",
        deadlineMs: 5000,
        signal: ac.signal,
      }),
    ).rejects.toBeInstanceOf(RouterError);
    expect(Date.now() - started).toBeLessThan(250);
  });

  it("respects deadline", async () => {
    const fetch = makeFetch({
      "/embeddings": () => jsonResponse(429, "slow"),
    });
    await expect(
      embed({ store: new MemoryStateStore(), env, fetch, now: () => 2000 }, {
        modelId: "nim-nemotron-3.5-embed-1b-2048",
        inputs: ["a"],
        inputType: "passage",
        deadlineMs: 1500,
      }),
    ).rejects.toBeInstanceOf(Exhausted);
  });

  it("aborts on signal", async () => {
    const ac = new AbortController();
    ac.abort();
    const fetch = makeFetch({
      "/embeddings": () => jsonResponse(200, JSON.stringify({ data: [{ embedding: vec(2048) }] })),
    });
    await expect(
      embed({ store: new MemoryStateStore(), env, fetch }, {
        modelId: "nim-nemotron-3.5-embed-1b-2048",
        inputs: ["a"],
        inputType: "passage",
        signal: ac.signal,
      }),
    ).rejects.toBeInstanceOf(RouterError);
  });

  it("sends dimensions 2048 for the 8b embedding model", async () => {
    const spy = vi.fn();
    const fetch = makeFetch({
      "/embeddings": (_u, init) => {
        spy(JSON.parse(String(init?.body)));
        return jsonResponse(200, JSON.stringify({ data: [{ embedding: vec(2048) }] }));
      },
    });
    await embed(
      { store: new MemoryStateStore(), env, fetch },
      { modelId: "nim-nemotron-3.5-embed-8b-2048", inputs: ["a"], inputType: "query" },
    );
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({
        model: "nvidia/nemotron-3.5-embed-8b",
        dimensions: 2048,
        input_type: "query",
      }),
    );
  });

  it("unknown model is NotConfigured", async () => {
    await expect(
      embed({ store: new MemoryStateStore(), env: {}, fetch: makeFetch({}) }, {
        modelId: "missing",
        inputs: ["a"],
        inputType: "passage",
      }),
    ).rejects.toBeInstanceOf(NotConfigured);
  });
});

describe("embed with Gemini (native batchEmbedContents)", () => {
  const geminiEnv = { GOOGLE_API_KEY: `${TEST_KEY},${TEST_KEY2}` };

  it("sends task types, 2048 output width and the key in x-goog-api-key, and returns unit vectors in order", async () => {
    const seen: Array<{ url: string; key: string; body: { requests: Array<{ taskType: string; outputDimensionality: number; model: string; content: { parts: Array<{ text: string }> } }> } }> = [];
    const fetch = makeFetch({
      ":batchEmbedContents": (url, init) => {
        const headers = init?.headers as Record<string, string>;
        const body = JSON.parse(String(init?.body));
        seen.push({ url: String(url), key: headers["x-goog-api-key"] ?? "", body });
        const embeddings = body.requests.map((_r: unknown, i: number) => ({ values: vec(2048, (i + 1) * 0.5) }));
        return jsonResponse(200, JSON.stringify({ embeddings }));
      },
    });
    const query = await embed({ store: new MemoryStateStore(), env: geminiEnv, fetch }, { modelId: "gemini-embedding-001-2048", inputs: ["Cay chanh phai tuoi?"], inputType: "query" });
    const passages = await embed({ store: new MemoryStateStore(), env: geminiEnv, fetch }, { modelId: "gemini-embedding-001-2048", inputs: ["a", "b", "c"], inputType: "passage", maxBatchSize: 2 });
    expect(seen[0]!.url).toContain("/models/gemini-embedding-001:batchEmbedContents");
    expect(seen[0]!.key.length).toBeGreaterThan(0);
    expect(seen[0]!.body.requests[0]).toMatchObject({ taskType: "RETRIEVAL_QUERY", outputDimensionality: 2048, model: "models/gemini-embedding-001" });
    expect(seen.slice(1).every((call) => call.body.requests.every((r) => r.taskType === "RETRIEVAL_DOCUMENT"))).toBe(true);
    expect(seen).toHaveLength(3);
    expect(passages.vectors).toHaveLength(3);
    for (const row of [...query.vectors, ...passages.vectors]) {
      expect(row).toHaveLength(2048);
      expect(Math.sqrt(row.reduce((sum, x) => sum + x * x, 0))).toBeCloseTo(1, 6);
    }
  });

  it("rejects a vector of the wrong width, and fails over to the next key on a bad key", async () => {
    const wrong = makeFetch({ ":batchEmbedContents": () => jsonResponse(200, JSON.stringify({ embeddings: [{ values: vec(768) }] })) });
    await expect(embed({ store: new MemoryStateStore(), env: geminiEnv, fetch: wrong }, { modelId: "gemini-embedding-2-2048", inputs: ["a"], inputType: "query" })).rejects.toBeInstanceOf(SchemaViolation);

    let calls = 0;
    const flaky = makeFetch({
      ":batchEmbedContents": () => {
        calls++;
        if (calls === 1) return jsonResponse(400, JSON.stringify({ error: { code: 400, message: "API key not valid. Please pass a valid API key.", status: "INVALID_ARGUMENT" } }));
        return jsonResponse(200, JSON.stringify({ embeddings: [{ values: vec(2048) }] }));
      },
    });
    const out = await embed({ store: new MemoryStateStore(), env: geminiEnv, fetch: flaky }, { modelId: "gemini-embedding-2-2048", inputs: ["a"], inputType: "query" });
    expect(out.vectors).toHaveLength(1);
    expect(calls).toBe(2);
  });

  it("is NotConfigured without a Gemini key", async () => {
    await expect(embed({ store: new MemoryStateStore(), env: {}, fetch: makeFetch({}) }, { modelId: "gemini-embedding-001-2048", inputs: ["a"], inputType: "query" })).rejects.toBeInstanceOf(NotConfigured);
  });
});

describe("rerank", () => {
  it("validates indices in range and unique", async () => {
    const fetch = makeFetch({
      "/reranking": () =>
        jsonResponse(200, JSON.stringify({ rankings: [{ index: 0, logit: 1 }, { index: 0, logit: 2 }] })),
    });
    await expect(
      rerank({ store: new MemoryStateStore(), env, fetch }, {
        query: "q",
        passages: ["a", "b"],
      }),
    ).rejects.toBeInstanceOf(SchemaViolation);
  });

  it("returns sorted rankings", async () => {
    const fetch = makeFetch({
      "/reranking": () =>
        jsonResponse(
          200,
          JSON.stringify({
            rankings: [
              { index: 1, logit: 0.5 },
              { index: 0, logit: 2.1 },
            ],
          }),
        ),
    });
    const out = await rerank({ store: new MemoryStateStore(), env, fetch }, {
      query: "When?",
      passages: ["first", "second"],
    });
    expect(out.rankings[0]?.index).toBe(0);
    expect(out.rankings[0]?.score).toBe(2.1);
  });

  it("treats rerank deadlineMs as a relative duration budget (P0-1)", async () => {
    let calls = 0;
    const fetch = makeFetch({
      "/reranking": () => {
        calls += 1;
        return jsonResponse(200, JSON.stringify({ rankings: [{ index: 0, logit: 1.5 }] }));
      },
    });
    const out = await rerank(
      { store: new MemoryStateStore(), env, fetch },
      {
        query: "When?",
        passages: ["in summer"],
        deadlineMs: 400,
      },
    );
    expect(calls).toBe(1);
    expect(out.rankings).toEqual([{ index: 0, score: 1.5 }]);
  });

  it("sends model and passage shape", async () => {
    const spy = vi.fn();
    const fetch = makeFetch({
      "/reranking": (_u, init) => {
        spy(JSON.parse(String(init?.body)));
        return jsonResponse(200, JSON.stringify({ rankings: [{ index: 0, logit: 1 }] }));
      },
    });
    await rerank({ store: new MemoryStateStore(), env, fetch }, {
      query: "q",
      passages: ["p"],
    });
    expect(spy).toHaveBeenCalledWith({
      model: "nvidia/nemotron-3.5-rerank-8b",
      query: { text: "q" },
      passages: [{ text: "p" }],
    });
  });
});