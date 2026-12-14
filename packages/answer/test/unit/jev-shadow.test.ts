import { describe, expect, it } from "vitest";
import {
  JEV_FLAG_THRESHOLD,
  JEV_MAX_CITATIONS,
  JEV_MODEL,
  jevShadowConfig,
  scoreRelevance,
  shadowCitations,
  startJevShadow,
  type FetchLike,
} from "../../src/jev-shadow";

const QUESTION = "Mai Linh có về Huế lần nữa không?";
const QUOTE = "Tháng 7 năm 2006 tôi về Huế.";

function fakeFetch(score: number | null, opts: { status?: number; shape?: unknown } = {}): { fetch: FetchLike; calls: Array<{ url: string; body: string; auth: string }> } {
  const calls: Array<{ url: string; body: string; auth: string }> = [];
  const fetch: FetchLike = async (url, init) => {
    calls.push({ url, body: init.body, auth: init.headers.Authorization ?? "" });
    const status = opts.status ?? 200;
    const body = opts.shape ?? { model: JEV_MODEL, answers: { relevance: { type: "noul", noul: score } }, usage: { input_tokens: 300, output_tokens: 1 } };
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  };
  return { fetch, calls };
}

describe("jevShadowConfig", () => {
  it("is off when the flag is unset, even with a key", () => {
    expect(jevShadowConfig({ JEV_TYPESAFE_API_KEY: "k" }).enabled).toBe(false);
  });
  it("is off when the flag is set to anything but the literal true", () => {
    expect(jevShadowConfig({ JEV_SHADOW_ENABLED: "1", JEV_TYPESAFE_API_KEY: "k" }).enabled).toBe(false);
    expect(jevShadowConfig({ JEV_SHADOW_ENABLED: "TRUE", JEV_TYPESAFE_API_KEY: "k" }).enabled).toBe(false);
  });
  it("is off without a key, even with the flag on", () => {
    expect(jevShadowConfig({ JEV_SHADOW_ENABLED: "true" }).enabled).toBe(false);
    expect(jevShadowConfig({ JEV_SHADOW_ENABLED: "true", JEV_TYPESAFE_API_KEY: "   " }).enabled).toBe(false);
  });
  it("is on only with the flag true and a key", () => {
    expect(jevShadowConfig({ JEV_SHADOW_ENABLED: "true", JEV_TYPESAFE_API_KEY: "k" }).enabled).toBe(true);
  });
});

describe("scoreRelevance", () => {
  it("sends the pinned model, the bearer key, and the quote as state", async () => {
    const { fetch, calls } = fakeFetch(0.1);
    await scoreRelevance({ question: QUESTION, quote: QUOTE, apiKey: "secret-key" }, fetch);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://api.typesafe.ai/v1/systemone");
    expect(calls[0]!.auth).toBe("Bearer secret-key");
    const body = JSON.parse(calls[0]!.body);
    expect(body.model).toBe(JEV_MODEL);
    expect(body.state).toBe(QUOTE);
  });

  it("returns the score on a valid answer", async () => {
    const { fetch } = fakeFetch(0.42);
    const result = await scoreRelevance({ question: QUESTION, quote: QUOTE, apiKey: "k" }, fetch);
    expect(result).toMatchObject({ ok: true, score: 0.42, tokens: 300 });
  });

  it("reports an HTTP error without throwing", async () => {
    const { fetch } = fakeFetch(null, { status: 429 });
    const result = await scoreRelevance({ question: QUESTION, quote: QUOTE, apiKey: "k" }, fetch);
    expect(result).toMatchObject({ ok: false, error: "http_429" });
  });

  it("rejects a malformed or out-of-range answer", async () => {
    const out = fakeFetch(1.7);
    expect(await scoreRelevance({ question: QUESTION, quote: QUOTE, apiKey: "k" }, out.fetch)).toMatchObject({ ok: false, error: "bad_shape" });
    const junk = fakeFetch(null, { shape: { answers: { relevance: { type: "choice", choice: "yes" } } } });
    expect(await scoreRelevance({ question: QUESTION, quote: QUOTE, apiKey: "k" }, junk.fetch)).toMatchObject({ ok: false, error: "bad_shape" });
  });

  it("turns a network failure into an error result", async () => {
    const failing: FetchLike = async () => {
      throw new TypeError("fetch failed");
    };
    const result = await scoreRelevance({ question: QUESTION, quote: QUOTE, apiKey: "k" }, failing);
    expect(result).toMatchObject({ ok: false, error: "network" });
  });
});

describe("shadowCitations", () => {
  it("flags a score below the threshold and not one at or above it", async () => {
    const low = fakeFetch(JEV_FLAG_THRESHOLD - 0.01);
    const high = fakeFetch(JEV_FLAG_THRESHOLD);
    const citation = [{ propositionIndex: 0, kind: "DIRECT", quote: QUOTE }];
    const [a] = await shadowCitations({ question: QUESTION, citations: citation, apiKey: "k" }, low.fetch);
    const [b] = await shadowCitations({ question: QUESTION, citations: citation, apiKey: "k" }, high.fetch);
    expect(a?.flagged).toBe(true);
    expect(b?.flagged).toBe(false);
  });

  it("caps the number of citations scored", async () => {
    const { fetch, calls } = fakeFetch(0.9);
    const many = Array.from({ length: JEV_MAX_CITATIONS + 4 }, (_, i) => ({ propositionIndex: i, kind: "DIRECT", quote: QUOTE }));
    const records = await shadowCitations({ question: QUESTION, citations: many, apiKey: "k" }, fetch);
    expect(records).toHaveLength(JEV_MAX_CITATIONS);
    expect(calls).toHaveLength(JEV_MAX_CITATIONS);
  });

  it("returns numbers and ids only: no question or quote text in any record", async () => {
    const { fetch } = fakeFetch(0.05);
    const [record] = await shadowCitations({ question: QUESTION, citations: [{ propositionIndex: 2, kind: "CORROBORATED", quote: QUOTE }], apiKey: "k" }, fetch);
    const serialised = JSON.stringify(record ?? {});
    expect(serialised).not.toContain("Huế");
    expect(serialised).not.toContain("2006");
    expect(Object.keys(record ?? {}).sort()).toEqual(["error", "flagged", "kind", "ms", "propositionIndex", "score", "tokens"]);
  });

  it("records a failed call without flagging it", async () => {
    const { fetch } = fakeFetch(null, { status: 529 });
    const [record] = await shadowCitations({ question: QUESTION, citations: [{ propositionIndex: 0, kind: "DIRECT", quote: QUOTE }], apiKey: "k" }, fetch);
    expect(record).toMatchObject({ score: null, flagged: false, error: "http_529" });
  });
});

describe("startJevShadow", () => {
  it("makes no call and no log when the flag is off", async () => {
    const { fetch, calls } = fakeFetch(0.5);
    const sink: string[] = [];
    startJevShadow({ enabled: false, apiKey: "k" }, QUESTION, [{ kind: "DIRECT", text: QUOTE }], () => sink.push("x"), fetch);
    await new Promise((r) => setTimeout(r, 10));
    expect(calls).toHaveLength(0);
    expect(sink).toHaveLength(0);
  });

  it("scores only grounded utterances when on, and passes records to the sink", async () => {
    const { fetch, calls } = fakeFetch(0.05);
    const records: unknown[] = [];
    startJevShadow({ enabled: true, apiKey: "k" }, QUESTION, [{ kind: "UNKNOWN", text: "x" }, { kind: "DIRECT", text: QUOTE }], (r) => records.push(...r), fetch);
    await new Promise((r) => setTimeout(r, 10));
    expect(calls).toHaveLength(1);
    expect(records).toHaveLength(1);
  });
});
