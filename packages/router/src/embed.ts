import { z } from "zod";
import {
  ATTEMPT_BUDGET_S,
  BUDGET_S,
  MAX_KEYS_PER_MODEL,
  PER_MINUTE,
} from "./constants";
import { getProvider, resolveBaseUrl } from "./catalog";
import { classifyHttp } from "./classify";
import { keyFingerprint, keyHint, loadProviderKeys } from "./keys";
import { addSecrets, redact } from "./redact";
import { AllBusy, Exhausted, NotConfigured, RouterError, SchemaViolation } from "./errors";
import { sleep } from "./sleep";
import type { RouterStateStore } from "./state/types";
import type { FetchFn, RouterDeps } from "./types";

export interface EmbeddingModel {
  id: string;
  provider: "nim" | "gemini";
  model: string;
  dimensions: 2048;
  requestDimensions?: number;
}

export const EMBEDDING_MODELS: Record<string, EmbeddingModel> = {
  "nim-nemotron-3.5-embed-1b-2048": {
    id: "nim-nemotron-3.5-embed-1b-2048",
    provider: "nim",
    model: "nvidia/nemotron-3.5-embed-1b",
    dimensions: 2048,
  },
  "nim-nemotron-3.5-embed-8b-2048": {
    id: "nim-nemotron-3.5-embed-8b-2048",
    provider: "nim",
    model: "nvidia/nemotron-3.5-embed-8b",
    dimensions: 2048,
    requestDimensions: 2048,
  },
  // NVIDIA retired or degraded both Nemotron embed functions (HTTP 400 DEGRADED, 410 Gone), so retrieval had no vectors.
  // Gemini embeds at 2048 dimensions natively, so it fits the same halfvec(2048) index shape. Its own vector space: a snapshot
  // built with one model must be queried with the same one. The 2048-wide output is a truncation, so it is normalised here.
  "gemini-embedding-001-2048": {
    id: "gemini-embedding-001-2048",
    provider: "gemini",
    model: "gemini-embedding-001",
    dimensions: 2048,
  },
  "gemini-embedding-2-2048": {
    id: "gemini-embedding-2-2048",
    provider: "gemini",
    model: "gemini-embedding-2",
    dimensions: 2048,
  },
};

const GEMINI_NATIVE_BASE = "https://generativelanguage.googleapis.com/v1beta";

const RERANK_URL =
  "https://ai.api.nvidia.com/v1/retrieval/nvidia/nemotron-3.5-rerank-8b/reranking";
const RERANK_MODEL = "nvidia/nemotron-3.5-rerank-8b";

const DEFAULT_BATCH_SIZE = 32;

const finite = z.number().refine((n) => Number.isFinite(n));

const embedResponseSchema = z.object({
  data: z.array(z.object({ embedding: z.array(finite) })),
});

const geminiEmbedResponseSchema = z.object({
  embeddings: z.array(z.object({ values: z.array(finite) })),
});

function l2Normalise(vector: number[]): number[] {
  let sum = 0;
  for (const x of vector) sum += x * x;
  const norm = Math.sqrt(sum);
  return norm > 0 ? vector.map((x) => x / norm) : vector;
}

const rerankResponseSchema = z.object({
  rankings: z.array(
    z.object({
      index: z.number().int(),
      logit: finite,
    }),
  ),
});

export interface EmbedOptions {
  modelId: string;
  inputs: string[];
  inputType: "passage" | "query";
  signal?: AbortSignal;
  deadlineMs?: number;
  maxBatchSize?: number;
}

export interface EmbedResult {
  vectors: number[][];
  modelId: string;
  keyFp: string;
  elapsedMs: number;
}

export interface RerankOptions {
  query: string;
  passages: string[];
  topN?: number;
  signal?: AbortSignal;
  deadlineMs?: number;
}

export interface RerankResult {
  rankings: { index: number; score: number }[];
  keyFp: string;
  elapsedMs: number;
}

async function acquireKey(
  store: RouterStateStore,
  provider: ReturnType<typeof getProvider>,
  model: string,
  keys: { fp: string; secret: string }[],
  deadlineMs: number,
  nowMs: number,
  rng: () => number,
  nowFn: () => number,
  signal?: AbortSignal,
): Promise<string> {
  if (signal?.aborted) throw new RouterError("aborted");
  const fps = keys.map((k) => k.fp);
  for (let i = fps.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [fps[i], fps[j]] = [fps[j]!, fps[i]!];
  }
  const rpm = provider.rpm ?? PER_MINUTE;
  while (nowMs < deadlineMs) {
    if (signal?.aborted) throw new RouterError("aborted");
    const r = await store.acquire({
      provider,
      model,
      keyFps: fps,
      rpm,
      nowMs,
      deadlineMs,
      sharedPaceId: provider.sharedQuota ? provider.name : undefined,
      signal,
    });
    if (signal?.aborted) {
      if (r.fp) await store.release({ provider, fp: r.fp }).catch(() => undefined);
      throw new RouterError("aborted");
    }
    if (r.fp) return r.fp;
    if (r.readyAtMs > deadlineMs) throw new AllBusy("all keys busy");
    const remaining = Math.max(0, deadlineMs - nowMs);
    await sleep(Math.min(50, Math.max(0, r.readyAtMs - nowMs), remaining), signal);
    if (signal?.aborted) throw new RouterError("aborted");
    nowMs = nowFn();
  }
  throw new AllBusy("all keys busy");
}

function headersRecord(h: Headers): Record<string, string> {
  const out: Record<string, string> = {};
  h.forEach((v, k) => {
    out[k] = v;
  });
  return out;
}

async function applyHttpFailure(
  store: RouterStateStore,
  provider: ReturnType<typeof getProvider>,
  model: string,
  keyFp: string,
  allFps: string[],
  status: number,
  raw: string,
  retryAfter: string | null,
  headers: Headers,
  nowMs: number,
): Promise<"retry" | "fail"> {
  const cls = classifyHttp({
    status,
    retryAfter,
    raw,
    headers: headersRecord(headers),
    nowMs,
    hasSchema: false,
    shape: { mode: "strict", drop: new Set() },
  });
  if (cls.kind === "retire") {
    await store.retire({ provider, fp: keyFp, nowMs });
    return "retry";
  }
  if (cls.kind === "model") {
    if (cls.demote) {
      const sec = status === 503 ? await store.overloadDuration({ provider, model, nowMs }) : 120;
      await store.demote({ provider, model, untilMs: nowMs + sec * 1000 });
    }
    return "fail";
  }
  const cool = cls.coolSeconds ?? 10;
  await store.cool({
    provider,
    fp: keyFp,
    model,
    seconds: cool,
    nowMs,
    allFps: status === 429 && provider.sharedQuota ? allFps : undefined,
  });
  return "retry";
}

function validateEmbeddings(
  parsed: z.infer<typeof embedResponseSchema>,
  expectedCount: number,
  dimensions: number,
): number[][] {
  if (parsed.data.length !== expectedCount) {
    throw new SchemaViolation(`expected ${expectedCount} embeddings, got ${parsed.data.length}`);
  }
  const vectors: number[][] = [];
  for (let i = 0; i < parsed.data.length; i++) {
    const row = parsed.data[i]!;
    if (row.embedding.length !== dimensions) {
      throw new SchemaViolation(
        `embedding[${i}] has ${row.embedding.length} dimensions, expected ${dimensions}`,
      );
    }
    vectors.push(row.embedding);
  }
  return vectors;
}

function validateRerankIndices(rankings: { index: number }[], passageCount: number): void {
  const seen = new Set<number>();
  for (const r of rankings) {
    if (r.index < 0 || r.index >= passageCount) {
      throw new SchemaViolation(`rerank index ${r.index} out of range [0, ${passageCount})`);
    }
    if (seen.has(r.index)) {
      throw new SchemaViolation(`duplicate rerank index ${r.index}`);
    }
    seen.add(r.index);
  }
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

type Auth = (key: string) => Record<string, string>;
const bearer: Auth = (key) => ({ authorization: `Bearer ${key}` });
const googleKey: Auth = (key) => ({ "x-goog-api-key": key });

async function nimPostJson(
  deps: RouterDeps,
  url: string,
  body: Record<string, unknown>,
  model: string,
  deadlineMs: number,
  signal: AbortSignal | undefined,
  onKeyFp: (fp: string) => void,
  providerName: "nim" | "gemini" = "nim",
  auth: Auth = bearer,
): Promise<unknown> {
  const nowFn = deps.now ?? (() => Date.now());
  const fetchFn: FetchFn = deps.fetch ?? globalThis.fetch.bind(globalThis);
  const rng = deps.rng ?? Math.random;
  const provider = getProvider(providerName);
  const keys = loadProviderKeys(provider, deps.env);
  if (!keys.length) throw new NotConfigured(`no key (${keyHint(provider)})`);
  addSecrets(keys);
  const fpToKey = new Map(keys.map((k) => [keyFingerprint(k), k]));
  const allFps = [...fpToKey.keys()];
  const keyRecords = keys.map((s) => ({ fp: keyFingerprint(s), secret: s }));

  let last = "no attempt";
  for (let tried = 0; tried < MAX_KEYS_PER_MODEL; tried++) {
    if (signal?.aborted) throw new RouterError("aborted");
    const nowMs = nowFn();
    if (nowMs >= deadlineMs) throw new Exhausted(`budget spent; last: ${last}`);

    const attemptDeadline = Math.min(deadlineMs, nowMs + ATTEMPT_BUDGET_S * 1000);
    let fp: string;
    try {
      fp = await acquireKey(deps.store, provider, model, keyRecords, attemptDeadline, nowMs, rng, nowFn, signal);
    } catch (e) {
      if (e instanceof AllBusy) {
        last = String(e);
        continue;
      }
      throw e;
    }
    const key = fpToKey.get(fp);
    if (!key) continue;
    onKeyFp(fp);

    const remaining = Math.max(100, attemptDeadline - nowFn());
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    signal?.addEventListener("abort", onAbort);
    const timer = setTimeout(() => controller.abort(), remaining);

    try {
      const res = await fetchFn(url, {
        method: "POST",
        headers: {
          ...auth(key),
          accept: "application/json",
          "content-type": "application/json",
          ...provider.extraHeaders,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      const raw = await res.text();
      if (res.status >= 400) {
        const action = await applyHttpFailure(
          deps.store,
          provider,
          model,
          fp,
          allFps,
          res.status,
          raw,
          res.headers.get("retry-after"),
          res.headers,
          nowFn(),
        );
        last = redact(`HTTP ${res.status}: ${raw.slice(0, 120)}`);
        await deps.store.release({ provider, fp });
        if (action === "fail") throw new Exhausted(last);
        continue;
      }

      let json: unknown;
      try {
        json = JSON.parse(raw);
      } catch {
        throw new SchemaViolation("response was not JSON");
      }
      await deps.store.release({ provider, fp });
      await deps.store.clearOverload({ provider, model });
      return json;
    } catch (e) {
      await deps.store.release({ provider, fp }).catch(() => undefined);
      if (e instanceof SchemaViolation || e instanceof Exhausted || e instanceof RouterError) throw e;
      const name = e instanceof Error ? e.name : "Error";
      if (name === "AbortError") {
        if (signal?.aborted) throw new RouterError("aborted");
        last = "deadline";
        throw new Exhausted(`budget spent; last: ${last}`);
      }
      last = redact(name);
      await deps.store.cool({
        provider,
        fp,
        model,
        seconds: 30,
        nowMs: nowFn(),
      });
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  }
  throw new Exhausted(`${providerName}-exhausted: ${last}`);
}

export async function embed(deps: RouterDeps, opts: EmbedOptions): Promise<EmbedResult> {
  const spec = EMBEDDING_MODELS[opts.modelId];
  if (!spec) throw new NotConfigured(`unknown embedding model ${opts.modelId}`);

  const provider = getProvider(spec.provider);
  const baseURL = spec.provider === "gemini" ? GEMINI_NATIVE_BASE : resolveBaseUrl(provider, deps.env);
  if (!baseURL) throw new NotConfigured(`no endpoint for ${spec.provider}`);

  const nowFn = deps.now ?? (() => Date.now());
  const t0 = nowFn();
  const budgetMs = opts.deadlineMs != null ? Math.max(0, Math.min(opts.deadlineMs, BUDGET_S * 1000)) : BUDGET_S * 1000;
  const deadlineMs = t0 + budgetMs;
  const batchSize = opts.maxBatchSize ?? DEFAULT_BATCH_SIZE;
  const batches = chunk(opts.inputs, batchSize);

  const vectors: number[][] = [];
  let lastFp = "";

  for (const batch of batches) {
    if (spec.provider === "gemini") {
      const taskType = opts.inputType === "query" ? "RETRIEVAL_QUERY" : "RETRIEVAL_DOCUMENT";
      const requests = batch.map((text) => ({
        model: `models/${spec.model}`,
        content: { parts: [{ text }] },
        taskType,
        outputDimensionality: spec.dimensions,
      }));
      const json = await nimPostJson(
        deps,
        `${baseURL}/models/${spec.model}:batchEmbedContents`,
        { requests },
        spec.model,
        deadlineMs,
        opts.signal,
        (fp) => {
          lastFp = fp;
        },
        "gemini",
        googleKey,
      );
      const parsedGemini = geminiEmbedResponseSchema.safeParse(json);
      if (!parsedGemini.success) throw new SchemaViolation(redact(parsedGemini.error.message));
      const rows = { data: parsedGemini.data.embeddings.map((row) => ({ embedding: row.values })) };
      vectors.push(...validateEmbeddings(rows, batch.length, spec.dimensions).map(l2Normalise));
      continue;
    }
    const body: Record<string, unknown> = {
      model: spec.model,
      input: batch,
      input_type: opts.inputType,
      encoding_format: "float",
      truncate: "END",
    };
    if (spec.requestDimensions != null) {
      body.dimensions = spec.requestDimensions;
    }

    const json = await nimPostJson(deps, `${baseURL}/embeddings`, body, spec.model, deadlineMs, opts.signal, (fp) => {
      lastFp = fp;
    });

    const parsed = embedResponseSchema.safeParse(json);
    if (!parsed.success) {
      throw new SchemaViolation(redact(parsed.error.message));
    }
    vectors.push(...validateEmbeddings(parsed.data, batch.length, spec.dimensions));
  }

  return {
    vectors,
    modelId: spec.id,
    keyFp: lastFp,
    elapsedMs: nowFn() - t0,
  };
}

export async function rerank(deps: RouterDeps, opts: RerankOptions): Promise<RerankResult> {
  if (!opts.passages.length) {
    return { rankings: [], keyFp: "", elapsedMs: 0 };
  }

  const nowFn = deps.now ?? (() => Date.now());
  const t0 = nowFn();
  const budgetMs = opts.deadlineMs != null ? Math.max(0, Math.min(opts.deadlineMs, BUDGET_S * 1000)) : BUDGET_S * 1000;
  const deadlineMs = t0 + budgetMs;
  let lastFp = "";

  const body = {
    model: RERANK_MODEL,
    query: { text: opts.query },
    passages: opts.passages.map((text) => ({ text })),
  };

  const json = await nimPostJson(deps, RERANK_URL, body, RERANK_MODEL, deadlineMs, opts.signal, (fp) => {
    lastFp = fp;
  });

  const parsed = rerankResponseSchema.safeParse(json);
  if (!parsed.success) {
    throw new SchemaViolation(redact(parsed.error.message));
  }

  validateRerankIndices(parsed.data.rankings, opts.passages.length);

  let rankings = parsed.data.rankings
    .map((r) => ({ index: r.index, score: r.logit }))
    .sort((a, b) => b.score - a.score);

  if (opts.topN != null && opts.topN > 0) {
    rankings = rankings.slice(0, opts.topN);
  }

  return {
    rankings,
    keyFp: lastFp,
    elapsedMs: nowFn() - t0,
  };
}