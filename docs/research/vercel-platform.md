# Vercel platform research (December 2026)

Research scratch install: `/tmp/vercel-research` (`npm i` on 2026-12-01). Versions from that tree unless noted.

| Package | Version | `engines` / notes |
|---------|---------|-------------------|
| `eve` | **1.6.0** | `node >= 24` |
| `workflow` | **5.8.1** | — |
| `ai` | **7.0.186** | `node >= 22` |
| `@ai-sdk/gateway` | **4.0.159** | — |
| `@vercel/functions` | **3.12.0** | — |
| `next` | **16.4.6** | — |
| `@neondatabase/serverless` | **1.2.2** | — |
| `drizzle-orm` | **0.45.4** | — |
| `mongodb` | **7.9.1** | — |
| `@upstash/redis` | **1.41.1** | — |
| `@upstash/ratelimit` | **2.2.4** | — |

Docs: Vercel/Neon/Upstash `.md` URLs via `curl`; bundled `node_modules/*/docs`; AI Gateway catalog `GET https://ai-gateway.vercel.sh/v1/models`.

---

## 1. eve (`eve` 1.6.0)

**What it is:** Filesystem-first framework for **durable backend AI agents** built on the Workflow SDK (Vercel Workflows on Vercel). Author layout under `agent/`: instructions, skills, tools, connections, channels, subagents, schedules, `agent.ts`.

**Sources:** `node_modules/eve/docs/README.md`, [Execution model & durability](https://eve.dev/docs/concepts/execution-model-and-durability), [Deploy to Vercel](https://eve.dev/docs/guides/deployment/vercel), [Built-in tools](https://eve.dev/docs/concepts/built-in-tools).

| Surface | Definition |
|---------|------------|
| Tools | `agent/tools/*.ts` (`defineTool`, or `eve/tools/*`) |
| Skills | `agent/skills/` |
| Channels | `agent/channels/` (Slack, custom HTTP, `eve` channel, …) |
| Subagents | `agent/subagents/` |
| Schedules | `agent/schedules/` + `eve/schedules/vercel` |
| Connections | OpenAPI / MCP |

**Deploy on Vercel:** `eve link`; gateway model strings + **OIDC** to AI Gateway; `eve build` or `withEve` in `vercel.ts` / `withEve` in Next.js. Default sandbox → **Vercel Sandbox**. Local workflow data: `.eve/.workflow-data` (Local World).

**Durability:** One session = one workflow; checkpoints at step boundaries; sleeps/HITL survive restarts. Sessions can hand off across deployments when idle.

**`defineDynamic` + `ctx.memo`:** Use `ctx.memo(key, fn)` inside `defineDynamic` to run expensive context loads once per key (e.g. predecessor transcript). Memo throw → turn retry; `null` → omit instruction. Keep recovered text as **`role: "user"`** historical context, not system instructions (`node_modules/eve/docs/concepts/execution-model-and-durability.mdx`).

```ts
import { defineDynamic, defineInstructions } from "eve/instructions";

export default defineDynamic(async (ctx) => {
  const id = ctx.session.predecessor?.sessionId;
  if (!id) return null;
  const content = await ctx.memo(id, async () => fetchTranscript(id));
  return content
    ? defineInstructions({ role: "user", content })
    : null;
});
```

### Posthumous fit (honest)

| Use case | Verdict |
|----------|---------|
| **Strict bounded conversation pipeline (no model tools/privileges)** | **Poor default fit.** eve is an *agent harness*: default **bash**, file, web, MCP, subagents, sandboxes. You can set `defaultTools: false` and omit tools, but you still ship an agent runtime designed for tool loops, not a fixed typed stage machine. |
| **Background evidence-extraction worker** | **Use Workflow SDK directly**, not eve. Extraction = durable steps + DB + `generateText`/`Output.object` without an agent loop. |
| **Operator assistant (Slack, approvals, runbooks)** | **Reasonable** if tools are explicit, approval-gated, and scoped — eve’s sweet spot. |

**“No privileged autonomous agents” violations if eve is used as-is:**

- Default **bash** / **write_file** in sandbox (shell + filesystem side effects).
- **web_fetch** / **web_search** without tight policy.
- **Subagents** with their own tools and sessions.
- **MCP connections** exposing external tool surfaces.
- **Schedules** invoking agent turns without human gate.
- **Channels** that let the model drive multi-turn autonomous work across days.

Mitigation (`defaultTools: false`, custom minimal tools, deny-all sandbox network, mandatory approvals) is possible but fights the framework’s defaults (`node_modules/eve/docs/README.md` “Legal and safeguards”).

---

## 2. Workflow SDK (`workflow` 5.8.1) & Vercel Workflows

**Sources:** `node_modules/workflow/README.md`, `node_modules/workflow/docs/getting-started/next.mdx`, [Vercel Workflows](https://vercel.com/docs/workflows.md), [Pricing & limits](https://vercel.com/docs/workflows/pricing.md), [Concepts](https://vercel.com/docs/workflows/concepts.md).

**Primitives:** `'use workflow'` orchestrator; `'use step'` for durable, retried units; `sleep()`; **hooks/webhooks** for external resume; streams; `start()` / `resumeHook()` from `workflow/api`.

**Next.js:** wrap `next.config.ts` with `withWorkflow` from `workflow/next`; exclude `/.well-known/workflow/` from middleware/proxy matchers (Next 16 `proxy.ts`).

**Retries:** Default **3** step attempts; `FatalError` = no retry; `RetryableError` + `retryAfter` for custom backoff (`node_modules/workflow/docs/foundations/workflows-and-steps.mdx`).

**Idempotency:** `start(workflow, args, { experimental_hook: { token, experimental_minRetention } })` — duplicate token → `HookConflictError` (`node_modules/workflow/docs/foundations/idempotency`).

**Limits (Vercel):** 10,000 steps/run; 25,000 events/run (Node); 50 MB step I/O; replay cap 240s; max step duration = [Function max duration](https://vercel.com/docs/functions/limitations.md).

**Worlds:** Local World (zero config, `npx workflow web`); Vercel World (Queues + persistence + dashboard).

**Hobby pricing:** 50,000 Workflow events/mo + 1 GB data written included; **no** Workflow Data Retained on Hobby; workflow API **50,000 req/min** (Pro 500k).

### Minimal Next.js example (matches installed SDK)

```ts
// next.config.ts
import { withWorkflow } from "workflow/next";
import type { NextConfig } from "next";
export default withWorkflow({} satisfies NextConfig);
```

```ts
// workflows/extract.ts
import { sleep } from "workflow";

export async function extractEvidence(jobId: string) {
  "use workflow";
  const raw = await loadArtifact(jobId);
  const structured = await runModelExtraction(raw);
  await sleep("1s");
  await persistResult(jobId, structured);
  return { jobId, ok: true };
}

async function loadArtifact(jobId: string) {
  "use step";
  return fetchFromS3(jobId);
}
async function runModelExtraction(raw: unknown) {
  "use step";
  return extractWithAiSdk(raw); // no tools
}
async function persistResult(jobId: string, data: unknown) {
  "use step";
  await saveToNeon(jobId, data);
}
```

```ts
// app/api/jobs/route.ts
import { start } from "workflow/api";
import { extractEvidence } from "@/workflows/extract";
import { NextResponse } from "next/server";

export async function POST(req: Request) {
  const { jobId } = await req.json();
  const run = await start(extractEvidence, [jobId]);
  return NextResponse.json({ runId: run.runId });
}
```

---

## 3. Vercel Queues & Schedules

**Queues** ([pricing](https://vercel.com/docs/queues/pricing.md)): billed per API operation; **Hobby includes first 1,000,000** queue ops/mo; message max **100 MB**; retention up to 7 days. Powers Workflow step dispatch.

**Schedules** ([overview](https://vercel.com/docs/schedules.md)): **Beta on all plans**; replaces legacy Cron Jobs.

| | Cron Jobs (legacy) | Schedules |
|--|-------------------|-----------|
| Hobby timing | Once per day, any time in scheduled hour | Jitter 1–15 min; **min every 15 minutes** on Hobby |
| Pro+ timing | Scheduled minute | Jitter 1–15 min |

Workflow platform limits: schedules/cron **no limit** per [workflow pricing](https://vercel.com/docs/workflows/pricing.md).

---

## 4. Vercel Functions (`@vercel/functions` 3.12.0)

**Sources:** [Limitations](https://vercel.com/docs/functions/limitations.md), [Fluid Compute](https://vercel.com/docs/fluid-compute.md), [Regions](https://vercel.com/docs/regions.md), [Vercel Functions package](https://vercel.com/docs/functions/functions-api-reference/vercel-functions-package.md).

| Topic | Detail |
|-------|--------|
| **Fluid compute** | Default execution model; in-function concurrency; background via `waitUntil` ([fluid compute](https://vercel.com/docs/fluid-compute.md)) |
| **Max duration** | Hobby: **300s** default & max. Pro/Ent: 300s default, **800s** max, **1800s** extended (beta) |
| **Memory** | Hobby **2 GB**; Pro/Ent **4 GB** |
| **Regions** | Default **`iad1`** for new projects. **Hobby: single region.** Pro+ multi-region. Ohio = **`cle1`** (`us-east-2`). Set `regions` / `functionFailoverRegions` in `vercel.json` ([region config](https://vercel.com/docs/functions/configuring-functions/region.md)) — deploy app to `cle1` for compute there; Workflow run data pinning is separate (`start(..., { region: 'cle1' })`) |
| **All region codes** | `arn1`, `bom1`, `cdg1`, **`cle1`**, `cpt1`, `dub1`, `fra1`, `gru1`, `hkg1`, `hnd1`, `iad1`, `icn1`, `kix1`, `lhr1`, `pdx1`, `sfo1`, `sin1`, `syd1`, `yul1` |
| **Streaming responses** | Response body limit **4.5 MB** except streamed responses ([limitations](https://vercel.com/docs/functions/limitations.md)) |
| **Request body** | **4.5 MB** default; **20 MiB** beta (Node/Python/Bun). **Use presigned S3/Neon Object Storage uploads**, not large POST bodies through Functions |
| **WebSockets** | `upgradeWebSocket()` in `@vercel/functions` **≥3.10.0** + `ws` pkg; platform-only; local Next needs **`vc dev`** ≥54.14.2 ([package docs](https://vercel.com/docs/functions/functions-api-reference/vercel-functions-package.md)) |
| **`waitUntil`** | `import { waitUntil } from '@vercel/functions'` — async work after response; inherits function timeout |
| **`attachDatabasePool`** | Call after creating `pg`/`mysql2`/`mongodb`/etc. pool so idle connections drain before instance freeze ([attachDatabasePool](https://vercel.com/docs/functions/functions-api-reference/vercel-functions-package.md)) |

```ts
import { attachDatabasePool, waitUntil } from "@vercel/functions";
import { Pool } from "@neondatabase/serverless";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
attachDatabasePool(pool);
```

---

## 5. AI SDK 7 (`ai` 7.0.186)

**Bundled docs:** `node_modules/ai/docs/`.

### Structured output

- **Preferred:** `generateText` / `streamText` with `output: Output.object({ schema })` (Zod / JSON Schema).
- **`generateObject` / `streamObject`:** documented as **deprecated** in v7 telemetry/docs — migrate to `Output.object` ([generating structured data](https://github.com/vercel/ai/blob/main/packages/ai/docs/03-ai-sdk-core/10-generating-structured-data.mdx)).

```ts
import { generateText, Output } from "ai";
import { z } from "zod";

const { output } = await generateText({
  model: "anthropic/claude-sonnet-5", // gateway string OK in v7
  output: Output.object({
    schema: z.object({ claim: z.string(), confidence: z.number() }),
  }),
  prompt: "...",
  abortSignal: AbortSignal.timeout(60_000),
});
```

### OpenAI-compatible providers

From `node_modules/ai/docs/03-ai-sdk-core/45-provider-management.mdx` — install **`@ai-sdk/openai-compatible`** (transitive with provider packs):

```ts
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";

const custom = createOpenAICompatible({
  name: "my-provider",
  apiKey: process.env.CUSTOM_API_KEY,
  baseURL: "https://api.example.com/v1",
  headers: { "X-Custom-Header": "value" },
  fetch: async (input, init) => {
    // per-request key rotation, logging, etc.
    return fetch(input, init);
  },
});
```

### Cancellation & errors

- `abortSignal` on `generateText`, `streamText`, `embed`, `embedMany`, `rerank`, `transcribe`, etc.
- `streamText` → `onError({ error })` for stream-time errors ([error handling](https://github.com/vercel/ai/blob/main/packages/ai/docs/03-ai-sdk-core/50-error-handling.mdx)).

### Embeddings, rerank, speech, transcription

| API | Status in v7 bundle |
|-----|---------------------|
| `embed` / `embedMany` | Stable ([lifecycle callbacks doc](https://github.com/vercel/ai/blob/main/packages/ai/docs/03-ai-sdk-core/65-lifecycle-callbacks.mdx)) |
| `rerank` | Stable (e.g. `cohere.reranking(...)`) |
| `generateSpeech` | Stable |
| `transcribe` | Stable (`experimental_transcribe` also exported from `ai` package types) |

---

## 6. AI Gateway

**Sources:** [AI Gateway](https://vercel.com/docs/ai-gateway.md), [BYOK](https://vercel.com/docs/ai-gateway/authentication-and-byok/byok.md), [Pricing](https://vercel.com/docs/ai-gateway/pricing.md), `node_modules/@ai-sdk/gateway/docs/00-ai-gateway.mdx`.

- **Auth:** Team API keys or **OIDC** on Vercel deployments (`createGateway({ apiKey })` or env `AI_GATEWAY_API_KEY`).
- **BYOK:** Paid tier; dashboard keys or **request-scoped** `providerOptions.gateway.byok` (AI SDK 7).
- **Providers in catalog (2026-12-01):** **523** models across **50+** provider prefixes including **anthropic**, **openai**, **google**, **deepseek**, **nvidia** (7), **meta**, **mistral**, **cohere**, etc. **No `openrouter/` prefix** in catalog snapshot.
- **Embeddings in catalog:** **18** model IDs matching `/embed/i` in `id`.
- **Free tier:** Subset of models + monthly free credits (starts on first request); full catalog needs purchased credits ([pricing](https://vercel.com/docs/ai-gateway/pricing.md)). **Token Pass:** Pro, $30/mo → $150 credit.
- **BYOK rotation:** Request-scoped BYOK supports **multiple credentials per provider, tried in order**; on failure, default behavior falls back to **Vercel keys**, not the next BYOK key (unless Fallback to Vercel Keys off — then fail or other provider). Dashboard BYOK: standby keys require **disabling** the active key — not automatic pool rotation. For **app-controlled rotation**, pass ordered keys per request and/or custom `fetch` on `createOpenAICompatible` / `createGateway` **outside** Gateway BYOK.

```ts
import { generateText } from "ai";

await generateText({
  model: "anthropic/claude-sonnet-5",
  prompt: "...",
  providerOptions: {
    gateway: {
      byok: {
        anthropic: [
          { apiKey: process.env.ANTHROPIC_KEY_A! },
          { apiKey: process.env.ANTHROPIC_KEY_B! },
        ],
      },
    },
  },
});
```

---

## 7. Neon

**Driver:** `@neondatabase/serverless` 1.2.2 — `neon()` HTTP (one query per fetch); `sql.transaction([...])` non-interactive multi-statement; **`Pool` / `Client` over WebSockets** for **interactive transactions** and `SET LOCAL` / RLS session vars (`node_modules/@neondatabase/serverless/README.md`). On Vercel Functions: create pool **inside** handler; `attachDatabasePool(pool)`; use `ws` constructor on Node ≤21.

**pgvector + HNSW:** Supported on Neon Postgres ([pgvector doc](https://neon.com/docs/extensions/pgvector.md)); HNSW index type documented with dimension limits per vector type.

**Neon Auth (2026):** **Managed Better Auth** (`@neon/auth`, `NEON_AUTH_BASE_URL`); legacy Stack Auth migration path documented ([migrate guide](https://neon.com/docs/guides/neon-auth.md) content via neon.com fetch). OIDC/session patterns via Better Auth UI components.

**Object Storage:** S3-compatible, branch-aware; regions include **`aws-us-east-2` (Ohio)** — endpoint pattern `*.storage.c-8.us-east-2.aws.neon.tech` (per product docs). Presigned GET/PUT up to **7 days**; multipart to **10 GiB**; single PUT to **5 GiB**; **free plan 5 GB** project storage ([overview](https://neon.com/docs/storage/overview.md), [objects](https://neon.com/docs/storage/objects.md)). No built-in CDN; CORS via S3-compatible client configuration (standard AWS SDK presigner patterns).

---

## 8. Drizzle vs Kysely vs raw SQL (Neon + RLS + pgvector)

| Approach | Notes |
|----------|--------|
| **Drizzle 0.45** | Type-safe schema + `drizzle-kit` migrations; good fit for Neon + `pgvector` columns via custom types/SQL; RLS policies often authored in raw SQL migration files |
| **Kysely** | Excellent query builder; needs separate migration tool; pairs well with `Pool` driver |
| **Raw SQL** | Simplest for **RLS policy DDL** and `SET LOCAL` session vars in transaction callbacks |

**Recommendation for Posthumous:** **Drizzle ORM + drizzle-kit** for app schema and pgvector tables; keep **RLS policies and security-definer helpers in SQL migrations**; use **`Pool` + transaction** wrapper that sets `SET LOCAL app.user_id = ...` per request.

---

## 9. Upstash Redis REST + ratelimit

**Sources:** `@upstash/redis` README, [Upstash billing](https://upstash.com/docs/redis/overall/billing.md).

- HTTP REST client — no TCP on Edge/Serverless.
- **EVAL / Lua:** Billed as 1 command + 1 per `redis.call` inside script ([billing](https://upstash.com/docs/redis/overall/billing.md)).
- **Pipelines / MULTI-EXEC:** Each command + `MULTI`/`EXEC` counted ([billing](https://upstash.com/docs/redis/overall/billing.md)).
- **Free tier:** 250 MB, **500K commands/mo**, 10 GB bandwidth, 10k cmd/s, 10 MB max request ([billing](https://upstash.com/docs/redis/overall/billing.md)).
- `@upstash/ratelimit` uses Redis sliding windows — compatible with REST driver.

---

## 10. MongoDB on Vercel Functions

**Driver 7.9.1:** Reuse **`MongoClient`** via module singleton; call **`attachDatabasePool(client)`** when using a compatible pool interface ([`@vercel/functions` db-connections](https://vercel.com/docs/functions/functions-api-reference/vercel-functions-package.md) lists MongoDB).

**Atlas M0:** See [MongoDB Atlas free tier limits](https://www.mongodb.com/docs/atlas/reference/free-shared-limits/) (shared RAM, storage cap, connection limits per tier).

**Non-canonical roles (ideas):** `evidence_ingest` (write-only to staging collections), `search_reader` (read views), `audit_append` (insert-only audit log) — enforce via Atlas custom roles + app user per function, not admin `readWriteAnyDatabase`.

---

## 11. Vercel CLI — pnpm monorepo (`apps/web`)

**Sources:** [Monorepos](https://vercel.com/docs/monorepos.md), [CLI env](https://vercel.com/docs/cli/env.md).

1. `cd` repo **root** (not `apps/web`) for `vercel link`.
2. Project **Settings → Build & Deployment → Root Directory** = `apps/web` ([root directory](https://vercel.com/docs/builds/configure-a-build#root-directory)).
3. Install: set **Root Directory** to repo root or use turbo filter in build command (`pnpm --filter web build`).
4. Env: `vercel env add NAME production` (repeat per env); `vercel env pull .env.local` merges into local file.
5. Deploy: `vercel` (preview) / `vercel --prod` from linked context; monorepo “skip unaffected” optional in root directory settings.

---

## Reference links (quick)

- Workflows: https://vercel.com/docs/workflows.md  
- Workflow SDK: https://workflow-sdk.dev  
- eve: https://eve.dev/docs  
- AI SDK: https://ai-sdk.dev  
- AI Gateway models: https://ai-gateway.vercel.sh/v1/models  
- Neon storage: https://neon.com/docs/storage/overview.md  

---

*Generated from installed npm docs + fetched vendor markdown, December 2026.*