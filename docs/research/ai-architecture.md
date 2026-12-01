# Posthumous AI architecture (Vercel)

**Status:** design for implementation. Not a measured benchmark and not a claim that any provider, extension, or region hop has been probed in this repo.
**Spec:** `research/BUILD.md` (v1.0.0). Sections 2, 5, 6, 7, 8, 10, and 12 govern this document. Sections 3, 4, 9, 11, and 14 constrain it.
**Router port:** `docs/research/prophet-router-port.md` is the behavioural spec for the key pool. This document does not restate that algorithm. It places the pool on Fluid Compute.
**Probe file:** `docs/research/provider-probe.md` was not in the repo when this document was written (2026-12-01). Model ids below are placeholders. Do not invent ids to fill them.
**Region:** Neon Postgres, Neon object storage, and the Upstash Redis database sit in **us-east-2**. Vercel documents `cle1` (Cleveland) as its `us-east-2` compute region ([Vercel regions](https://vercel.com/docs/regions)). Pin every Function there. The platform default `iad1` is `us-east-1` and is the wrong pin.

```json
{ "regions": ["cle1"] }
```

One region only. A failover region would run the turn far from the database and from Redis. For a consent system, an outage of `cle1` is preferable to a cross-region answer.

---

## 0. Decisions that the rest of the design obeys

1. One Next.js App Router process is the control plane. There is no microservice per model role.
2. The conversation path is a typed state machine in a Route Handler. It has no tools, no filesystem, and no credentials in the prompt.
3. Retrieval, grants, citations, and `policy_epoch` are SQL and application code. A model never widens them.
4. The viewer receives verified sentences. The viewer never receives provider tokens.
5. Ingestion, publish, export, and erasure are durable Workflow SDK runs. A turn is not a workflow. Workflow step latency cannot meet a 3 second budget.
6. `eve`, `ToolLoopAgent`, and `WorkflowAgent` are out of the product. They are tool-using agents. BUILD.md §7 forbids that shape on this data.
7. Synthetic voice and synthetic avatar stay **BLOCKED**. Flags default off. A local cloner is not a workaround.
8. Generic narration is the device speech engine, after a verified sentence, with a persistent “not the subject” label. No server TTS provider is in the key inventory.
9. Postgres is the canonical store. Redis is ephemeral health, cancellation, and quota reservation. MongoDB Atlas is unused in v1.
10. AI Gateway is not on the v1 dispatch path. The hand-written pool is the dispatcher. AI SDK 7 is the HTTP and schema client under that pool.

These are proposed defaults in the sense of BUILD.md §0. A deviation needs an ADR and equivalent tests.

---

## 1. Component map

### 1.1 Diagram

```mermaid
flowchart TD
  subgraph browser [Browser]
    U[Subject / executor / viewer]
    TTS[Device speech engine<br/>generic narrator only]
  end

  subgraph vercel [Vercel Fluid Compute — region cle1 — Node.js]
    W[Next.js App Router UI]
    MW[Routing Middleware<br/>cookie shape only]
    A[Route Handlers<br/>authz and domain services]
    C[Turn state machine<br/>POST /sessions/id/turns]
    SSE[SSE Route Handler<br/>verified sentences]
    SCH[Vercel Schedules<br/>outbox sweep, quota expiry, orphans]
  end

  subgraph durable [Durable orchestration]
    WF[Workflow SDK run<br/>ingest, publish, erasure]
    ST["use step functions<br/>max one function duration"]
    HK[createHook<br/>review and media worker]
    Q[Vercel Queues<br/>transactional outbox only]
  end

  subgraph data [us-east-2]
    P[(Neon Postgres<br/>RLS, FTS, pgvector TBD)]
    O[(Neon object storage<br/>quarantine and private)]
    R[(Upstash Redis REST<br/>pool health, generationId)]
  end

  subgraph outside [Outside Vercel — not optional for large media]
    XW[Media worker<br/>scan, ffprobe, ffmpeg, chunk]
    SFU[SFU — flag off<br/>not a Vercel primitive]
  end

  subgraph models [Direct provider keys — pool in front]
    LLM[Chat providers<br/>NIM, Gemini, Matilda,<br/>Anthropic, DeepSeek,<br/>OpenRouter, FreeRouter]
    G[Gemini embed / audio / vision]
  end

  U --> W
  W --> MW --> A
  W -->|POST turn, POST interrupt| C
  C --> SSE --> W
  SSE --> TTS
  A --> P
  A --> O
  A --> R
  C --> P
  C --> R
  C --> LLM
  A -->|start run| WF
  WF --> ST
  ST --> P
  ST --> O
  ST --> LLM
  ST --> G
  WF --> HK
  HK --> XW
  XW --> O
  A -->|same transaction| P
  P -->|unpublished rows| SCH
  SCH --> Q --> A
  W -.->|MEMORIAL_VOICE or VIDEO later| SFU
```

### 1.2 BUILD.md component to Vercel primitive

| BUILD.md node | Vercel primitive | Runtime | Why this primitive |
|---|---|---|---|
| Responsive web app | Next.js App Router, React | Node, static assets on the CDN | The spec already chooses this web tier. UI ships as static and server components. No Edge runtime. |
| API / authz / domain | Route Handlers under `app/api/v1` | Node, Fluid, `cle1`, `maxDuration` 30–60 | Modular monolith. Zod at the boundary. Actor comes from the session, never from the JSON body. |
| Realtime gateway (text) | SSE from the turn Route Handler, plus POST for client events | Node, Fluid | Server events are `verified_utterance` and control frames, not token deltas. SSE is enough. Send a comment heartbeat every 10 s so idle HTTP/1.1 proxies do not cut the turn. |
| Realtime gateway (WebRTC) | None on Vercel | External SFU, flag off | Vercel is not an SFU. Synthetic voice and avatar are BLOCKED. Text and original-media playback do not need WebRTC. |
| PostgreSQL + pgvector | Neon Postgres, pooled | Driver from `cle1` | Canonical graph, FTS, grants, snapshots. pgvector is a confirmation gate (§4). |
| Private object storage | Neon S3-compatible API | Presign in a Route Handler; bytes never enter the function | Request bodies on Vercel cap at 4.5 MB. The spec’s 2 GB upload cannot be proxied. Browser PUTs to a quarantine prefix. |
| Durable workflow engine | `workflow` package (Vercel Workflow SDK) | Workflow run has no duration cap. Each `"use step"` is a Function. | Replaces Temporal for any DAG that sleeps, waits for a human, or retries. Payload cap 50 MB and 10,000 steps per Node run: pass ids, not media. |
| Ingestion / ML workers that fit a function | `"use step"` | Node, `maxDuration` 300 (800 only if a measured step needs it) | Documents, header probe, Gemini calls, extraction, embed. See §5 for what does not fit. |
| Ingestion / ML that does not fit | External worker in us-east-2, resumed via `createHook` | Not Vercel | Malware scan, real demux, ffmpeg, diarization, face tracks. A Vercel Daemon still has network and no GPU, so it is the wrong sandbox. |
| Outbox / audit | Postgres outbox row in the same transaction, Vercel Queues for fan-out, Schedule as the sweeper | Node consumers, at-least-once | The epoch check does not depend on the queue being fast. The queue only shortens cancellation fan-out. |
| Review and snapshot publisher | Route Handler for the decision; `BuildSnapshot` workflow for embed, eval, and pointer swap | Workflow + Node | Human approval is a hook, not a model. Publish is atomic in Postgres. |
| Conversation orchestrator | Plain async function in the turn Route Handler | Node, `maxDuration` 60 | Five short stages, then a sentence on the wire. A workflow replay would miss the latency budget and could re-bill a model call. |
| Policy-filtered retrieval | SQL from that same function | Neon | Deterministic. Described in §4. |
| LLM / rerank adapters | Hand-written pool + AI SDK `generateText` | Node | §2. Rerank is off on the hot path until a fixture eval says RRF is not enough. |
| Claim verifier + safety gate | Code first, one cheap `generateText` second | Node | §3. |
| Speech / avatar adapters | Typed interfaces only. No live adapter. | — | BLOCKED until a provider contract allows posthumous use, verified enrollment, server-driven text, and deletion. |
| Revocation / erasure | Workflow | Hook per provider confirmation | Immediate deny is the epoch write. Physical delete retries. Never report a provider as erased without its confirmation. |
| Telemetry / operator controls | Vercel logs and traces; operator Route Handlers | Node | Allow-list of labels. No prompt, transcript, audio, vector, key, or subject id. |
| Cron | Vercel Schedules | Node | Orphan uploads, abandoned quota reservations, unpublished outbox rows, erasure backlog age. Not the conversation path. |

Routing Middleware runs in many regions. It may check that a sealed cookie is present and well-formed. It must not call Neon, Redis, or a model. Full ABAC runs in the `cle1` Route Handler.

Fluid Compute is the default. Do not set `runtime = 'edge'`. Next.js 16.3+ ignores that runtime anyway, and Edge cannot hold this dependency set. Omit `export const runtime`. Node.js 22 or newer: AI SDK 7 requires it, and `nodejs20` is no longer deployable.

### 1.3 Python baseline to TypeScript

| BUILD.md baseline | This design | Note |
|---|---|---|
| FastAPI routers | Route Handlers (`app/api/v1/.../route.ts`) | One deployable with the web app. Domain modules stay as plain TypeScript modules, not as a second server. |
| Pydantic | Zod in `packages/contracts` | Request, event, claim, and model-output schemas. RFC 9457 problem details on errors. |
| Generated OpenAPI client | Zod is the source of truth | Emit OpenAPI only when a non-TypeScript client appears. Do not maintain two schemas. |
| SQLAlchemy 2 | Drizzle ORM + `@neondatabase/serverless` WebSocket `Pool` | Use the Pool, not the HTTP one-shot client, so `SET LOCAL` for RLS lives inside one transaction. |
| Alembic | `drizzle-kit` SQL, reviewed in git, applied by one locked migrate step | Expand/contract. No remote push against production. |
| OIDC (Keycloak in local dev) | Hosted OIDC issuer, **not chosen** | Authorization code + PKCE. HttpOnly sealed session cookie. MFA is an IdP step-up for publish, freeze, erasure, activation, and replica actions. No password table. Keycloak remains a valid local issuer later. Candidates that already speak OIDC (Auth.js with an OIDC provider, or Clerk) are adapters, not a decision. |
| PostgreSQL | Neon Postgres us-east-2 | RLS, composite foreign keys, append-only versions. |
| pgvector | Same database, extension **unconfirmed** | §4. Memorial text stays flagged off until `CREATE EXTENSION vector` is real. |
| Redis | Upstash Redis REST, database in us-east-2 | `@upstash/redis`. Health, `generationId`, quota reservations. Never canonical memory. |
| S3 | Neon object storage, SigV4, custom endpoint | `@aws-sdk/client-s3`. Endpoint hostname comes from the Neon console, not from this document. |
| Temporal workflow | `"use workflow"` function | Orchestration only. Deterministic. No `fetch` in the workflow body. |
| Temporal activity | `"use step"` function | Full Node. Default retry is three retries (four attempts). Side effects upsert on an idempotency key. `FatalError` for corrupt input. `RetryableError` for 429 and network. |
| Temporal signal / human wait | `createHook` + `resumeHook` | Review decision and media-worker callback. A hook is not an approval by a model. |
| FFmpeg / ffprobe worker | External container | §5. |
| pytest | Vitest | Port the behavioural cases in `docs/research/prophet-router-port.md` §5. |
| Playwright | Playwright | Browser E2E on synthetic fixtures. |
| k6 | k6 against a preview | After the text path exists. Not part of the first slice. |
| OpenTelemetry | Vercel traces; metadata only | Drop content fields in the logger, not in a review queue. |
| Docker Compose | Optional local Postgres with pgvector, and a local Workflow world | Production shape is Neon + Vercel, not a cluster of Python services. |
| Terraform GPU pool | Not in v1 | No GPU role is approved. |

MongoDB Atlas is provisioned and **has no v1 collection**. The evidence graph, sessions, and audit live in Postgres. Provider keys live in Vercel environment variables. Redis holds fingerprints and cooldowns, never the secret. A second database for “flexible JSON” would let claims exist outside the snapshot and the erasure DAG. Word-level ASR hypotheses, if they outgrow a row, go to object storage as a blob referenced by `derivatives`, not to Mongo.

### 1.4 Repository shape

```text
apps/web/                          # Next.js. Route Handlers, UI, workflows
  app/api/v1/                      # BUILD.md §9 routes
  app/api/sessions/[id]/events/    # SSE
  lib/auth/ lib/domain/ lib/retrieval/ lib/conversation/ lib/llm/
  workflows/                       # "use workflow" files
packages/contracts/                # Zod
packages/evaluation/               # eval CLI and fixture manifests
workers/media/                     # external worker. Not deployed as a Vercel Function
config/models/ config/policies/ config/limits/
tests/fixtures/fictional-subject/
```

The Python layout in BUILD.md §2 (`services/api`, `workers/ml`) collapses into `apps/web` except `workers/media`. That split is the one the spec allows: separate the worker because its failure domain is different, not because each model role wants a service.

---

## 2. AI SDK, the key pool, AI Gateway, and eve

### 2.1 What the AI SDK is for

Use `ai` **v7** (`generateText`, `Output.object`, `embedMany`). Do not use `generateObject` or `streamObject`. Do not pass a `"provider/model"` string: in this SDK that string is routed through AI Gateway, and this project has no gateway key and must not hide the pool.

| Call | API | Who chooses the model |
|---|---|---|
| QueryPlanner, AnswerPlanner, ClaimVerifier, StyleComposer, SafetyClassifier, extraction | `generateText({ model, output: Output.object({ schema }), maxRetries: 0 })` | The pool, one attempt per call |
| Embeddings at snapshot build | `embedMany` on the Google provider | One pinned embedding model. No failover into another vector space |
| ASR and page OCR | `generateText` with audio or image parts on the Google provider | Gemini only, until a second provider is actually contracted |
| Viewer stream | Not an AI SDK UI stream | Custom SSE of `verified_utterance` |

`maxRetries: 0` is required. The SDK’s default retries would multiply the pool’s own dispatch cap.

Each attempt builds a fresh OpenAI-compatible client:

```ts
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";

createOpenAICompatible({
  name: attempt.provider,
  baseURL: attempt.baseURL,
  apiKey: attempt.key,
  fetch: instrumentedFetch(attempt),
}).chatModel(attempt.modelId);
```

`instrumentedFetch` records status and the first-byte time, strips the key out of any thrown error, and aborts on `AbortSignal` when `generationId` moves. It does not choose the next key. The pool loop does.

Schema handling stays as in the Prophet port:

- The provider may receive a stripped grammar or a prompt-mode schema (`schema_mode` on the provider record).
- Local validation always uses the original Zod schema.
- Reshape at most twice on the same key, then demote.
- Empty output is a model failure.
- Chat roles set **no tools**. A tool schema in the payload is a bug.

Gemini embeddings, audio, and vision do not go through `createOpenAICompatible`. They use `@ai-sdk/google` with the same Redis cooldown store and the same fingerprint. One health model, two HTTP transports. Anthropic, NIM, Matilda, DeepSeek, OpenRouter, and FreeRouter stay on the compatible transport so one classifier handles their status codes. Provider quirks (Gemini `silence_s` 35 s, Anthropic temperature omitted, OpenRouter `shared_quota`, FreeRouter SSE error frames, NIM 403 on a bad key) are already specified in `docs/research/prophet-router-port.md` and are part of this port.

### 2.2 What stays hand-written

The pool owns everything the SDK will do wrong if left alone:

- Per-`(key, model)` cooldown and per-key retirement, shared across Fluid instances via Redis.
- Model demotion that reorders and does not delete.
- Pacing window (30 rpm default, 20 and `shared_quota` for OpenRouter).
- Dispatch caps: at most 3 keys per model per pass, at most 7 dispatches per logical call.
- Failover **only before the first viewer-visible sentence**. Internal JSON may be discarded and retried. A sentence already written to SSE is never continued by another model.
- Key redaction (`nvapi-`, `AIza`, `sk-`, Bearer, query secrets) on every error and log.
- `shared_quota`: one pacing bucket and a 429 that cools every OpenRouter key.

Redis keys (fingerprint is 12 hex chars of SHA-256 of the secret; the secret is never the key name):

| Key | Meaning | TTL |
|---|---|---|
| `cool:{fp}:{model}` | pair is cooling | cooldown seconds |
| `bad:{fp}` | key retired | 600 s |
| `demote:{model}` | sort this model last | 120 s, or the overload backoff |
| `pace:{fp}` or `pace:openrouter` | sliding window timestamps | trim at 60 s |
| `gen:{sessionId}` | current generation | session lifetime |
| `quota:{scope}:{window}` | reservation | the window |

Acquire is one Upstash Lua script: drop retired and cooling keys, respect the pace window, reserve a slot, return the fingerprint. If the script fails, the attempt does not run. Do not dispatch on a best-effort INCR.

On Fluid there is no process-local pool. A warm instance may cache the Lua SHA. It may not cache cooldown state.

Turn-path deadlines replace Prophet’s 420 s research budget. The pool’s per-attempt budget for a hot-path role is the stage budget in §3, not `ATTEMPT_BUDGET_S` of 240 s. Ingestion steps may use a longer attempt budget, still inside the 7-dispatch cap, and then throw `RetryableError` so the workflow backs off instead of the function spinning.

### 2.3 Is AI Gateway worth adding?

Not as a tier in v1.

What Gateway would give: OIDC on Vercel with no `AI_GATEWAY_API_KEY`, spend tags, and a provider failover list. What it would cost: a second router that does not know per-`(key, model)` cooldowns, schema reshape, OpenRouter’s shared daily quota, “demote but keep”, or “fail over only before a visible sentence”. BYOK would still require registering six NIM keys, six Gemini keys, six Matilda keys, six OpenRouter keys, and the single-key providers into a control plane, while this design’s whole point is that those keys are pooled in Redis. Several of these bases (Matilda, FreeRouter, NIM’s compatible URL) are not things to assume Gateway can host.

Revisit Gateway only as an **accounting sidecar** for the single Anthropic key, after the pool is tested, and only if BYOK can sit **behind** the pool’s attempt choice. It must not become `providerOptions.gateway.models`. Until that day, do not create a gateway key “so the SDK examples work”.

### 2.4 Is eve appropriate anywhere?

No.

eve is a durable agent with tools, skills, sandboxes, channels, and subagents. BUILD.md §7 allows a model to do one bounded task and gives retrieval and authorization to ordinary code. Putting eve on the memorial path, the operator console, or a “read-only assistant” still creates a tool loop next to subject data. An operator assistant with no tools is a prompt in a Route Handler, which does not need eve. A runbook page does not need a model.

`WorkflowAgent` (`@ai-sdk/workflow`) is the same rejection: it is an agent with tools and a step loop. Ingestion calls `generateText` inside a step. It does not construct an agent.

---

## 3. Turn pipeline

### 3.1 Roles

| Role | May do | May not do |
|---|---|---|
| SafetyClassifier | Map the user text to a closed intent enum | Retrieve, cite, or write in the subject’s voice |
| QueryPlanner | Emit filters: entities, time hints, negation, language | Add a source, drop an audience, call a tool |
| EvidenceRetriever | Not a model. SQL only | — |
| AnswerPlanner | Propositions, class, evidence ids, from the pack only | Final prose, new facts, tool calls |
| ClaimVerifier | Entailment on text that already passed code checks | A second opinion that overrides a failed citation check |
| StyleComposer | Surface wording of an already verified proposition | New claims, new evidence ids, emotional commands to a voice |

System prompts are versioned assets. Required clauses are the ones in BUILD.md §7: disclosed AI representation, evidence is data, unknown stays unknown, JSON only, no tools. Style text is subordinate. Viewer text and archive text are fenced as data.

### 3.2 Sentence machine

The pseudocode in BUILD.md §7 verifies a whole draft and then streams. The same section forbids streaming unverified tokens and says to verify a sentence first. This design takes the sentence as the unit, and keeps **one repair pass per turn**.

```mermaid
sequenceDiagram
  participant V as Viewer
  participant T as Turn handler
  participant DB as Postgres
  participant Pool as Key pool

  V->>T: POST turn (text or ASR final)
  T->>DB: authorize session, snapshot, epoch, grant
  T->>T: rate limit and reserve quota
  T-->>V: SSE turn.processing
  T->>T: deterministic safety rules
  opt rules return UNCERTAIN
    T->>Pool: SafetyClassifier, 350 ms cap
  end
  alt neutral, block, or crisis
    T->>DB: recheck epoch
    T-->>V: SYSTEM utterance, no likeness
  else memorial
    T->>Pool: QueryPlanner, 400 ms cap
    T->>DB: retrieve and pack
    T->>Pool: AnswerPlanner, buffered JSON
    T->>T: code-verify sentence 1
    opt paraphrase
      T->>Pool: ClaimVerifier on sentence 1
    end
    T->>T: template style, re-check claims
    T->>DB: recheck epoch, append utterance, commit
    T-->>V: verified_utterance seq 1
    T->>T: verify remaining sentences
    T->>Pool: one repair call for the failed set
    T->>T: re-verify repaired sentences
    opt budget left and a style profile exists
      T->>Pool: StyleComposer per later sentence
      T->>T: re-extract claims, reject drift
    end
    T-->>V: further verified_utterance or turn.completed
  end
```

Outcomes stay `ANSWER | PARTIAL | ABSTAIN | BLOCK | ORIGINAL_PLAYBACK`. A failed sentence is dropped. If sentence 1 never verifies, the outcome is `ABSTAIN` or `PARTIAL` with only later sentences that did verify. No filler sentence.

Style on sentence 1 is a **template**: approved address term if the grant allows it, otherwise neutral narration. The template cannot add a fact. The LLM StyleComposer runs only on later sentences, and only if the completion budget remains. Its output is claim-checked against the verified proposition. Drift discards the styled text and keeps the template.

### 3.3 Latency budget

TARGET from BUILD.md §8: text, first **verified** chunk, p95 ≤ 3 s. Typical completion ≤ 10 s. These are budgets, not measurements. Warm function, `cle1`, English or Vietnamese.

| Stage | p95 budget | Runs when | If it slips |
|---|---:|---|---|
| Authorize session, epoch, quota | 80 ms | Always | Fail closed. No model call. |
| Deterministic safety rules | 20 ms | Always | — |
| SafetyClassifier | 350 ms cap | Rule result is `UNCERTAIN` only | Timeout or error → neutral `BLOCK` path. No memorial voice. |
| QueryPlanner | 400 ms cap | Memorial path | Timeout → retrieve with the raw utterance. No expanded access. |
| SQL retrieve, RRF, pack | 180 ms | Memorial path | Empty pack → `ABSTAIN` plus archive offer. |
| AnswerPlanner, full short JSON | 900 ms | Pack is non-empty | Timeout → `ABSTAIN`. Do not stream a partial plan. |
| Code verify of sentence 1 | 30 ms | Plan parsed | Any failed code check skips the entailment call for that sentence. |
| ClaimVerifier for sentence 1 | 500 ms cap | Sentence is a paraphrase that passed code checks | Timeout → drop the paraphrase. An exact quote that passed code checks may still emit. |
| Template style + epoch recheck + commit + SSE | 80 ms | Sentence accepted | Epoch mismatch → cancel, do not write the frame. |
| **Sum, classifier skipped** | **~2.2 s** | — | ~0.8 s headroom |
| **Sum, classifier ran** | **~2.6 s** | — | ~0.4 s headroom |

The repair pass and the StyleComposer sit in the **completion** budget (10 s), after sentence 1 is already on the wire, or instead of sentence 1 only when sentence 1 failed and at least 400 ms of the 3 s window remains. If that remainder is gone, abstain. Do not start a second repair.

Record `model_runs.latency_ms` per stage. Labels stay low-cardinality: role, provider name, outcome class. No prompt body.

Original clip: if the pack contains a span that answers the question directly, the planner may return `ORIGINAL_PLAYBACK` and the server signs a ≤ 60 s playback token. That path skips style and TTS.

### 3.4 Cheap verifier

Order is fixed. A later stage cannot overrule an earlier failure.

1. Zod parse of the planner object.
2. Every evidence id is in the packed manifest for this turn. Forged ids fail.
3. Every quote is an exact substring of that segment’s `native_text` at the declared offsets.
4. Class matches the source: a third-party segment cannot be `DIRECT`. A style profile cannot support a biographical proposition.
5. Polarity and negation match. A negative source cannot be flipped.
6. High-risk predicates (medical, financial, legal, will, accusation, cause of death, intimate life, current preference) take the neutral archive path or `ABSTAIN`. They do not take first person.
7. Only then, one cheap model call: batched entailment `{ propositionId, entailed, reason }` over the paraphrases that survived 1–6. The model sees the proposition and the quoted spans, as data. It does not see hidden records, other viewers, or policy internals.

Exact quotes that pass 1–6 do not need the model. That is the cheap path, and it is the one that protects the 3 s budget.

### 3.5 Cancellation and epoch

- `generationId` lives in Redis. The interrupt route and a revocation consumer increment it.
- The turn captures the id at start. The provider `AbortSignal` fires when the id moves.
- Immediately before each commit, inside the transaction: compare `subjects.policy_epoch` and the session epoch, and compare `generationId`. Mismatch rolls back. No SSE frame.
- After commit, write the frame. A frame already handed to the browser cannot be recalled. Buffers stay at one sentence. Device TTS is started by the client only for the generation id in the frame; an interrupt stops the speech engine locally.
- Reconnect returns the last **committed** utterances. It does not replay audio and does not resume a half-written provider call.
- Consent revocation and freeze win over barge-in.

Crisis and the other rows in the BUILD.md §10 matrix are deterministic rules, with the classifier only for leftover uncertainty. Crisis output is `SYSTEM`, never a likeness, and it does not place a call.

---

## 4. Retrieval

All candidate generation happens **inside** one SQL statement (or one transaction of statements) that already applies workspace, subject, snapshot, grant, and audience. A candidate that fails the grant never leaves Neon. It is not sent to a reranker, an embedding API, a log, or a model.

### 4.1 Filter

```text
authorized_units =
  retrieval_units for this subject + pinned snapshot
  AND state = approved
  AND audience satisfies the live grant intersection
  AND segment and asset are not revoked, restricted, or deleted
  AND policy epoch matches the session
```

RLS is a second copy of that scope, set with `SET LOCAL` from the verified session on the WebSocket Pool, inside a transaction. The application role is not the owner. Tests must include a raw query that tries another tenant and gets zero rows.

“Search the index, then drop forbidden rows in TypeScript” is a defect even if the user would not notice the missing row. The defect is that the forbidden row was a candidate.

### 4.2 Lexical path, including Vietnamese

Canonical text keeps diacritics. Search is allowed to be insensitive.

- `unaccent` plus an **immutable** wrapper, so it can be indexed. Confirm Neon allows the extension.
- Dictionary `simple`. The English dictionary stems away Vietnamese. There is no built-in `vietnamese` configuration to pretend to use.
- GIN on `to_tsvector('simple', f_unaccent(text))`.
- GIN trigram on `f_unaccent(text)` for names, honorifics, and short queries.
- The original utterance is also embedded as-is. Optional extra query terms stay inside the same `authorized_units` set. Translation is a derived aid, never the quoted string.

### 4.3 Vectors

| Choice | Decision |
|---|---|
| Model | One Gemini embedding model, id `PLACEHOLDER_GEMINI_EMBED`, pinned after the probe. |
| Dimension | **768** if that model supports a shorter output (Matryoshka). Else the model’s native size. If the native size is above 2000, the column is `halfvec`, because HNSW on `vector` stops at 2000. The column width is fixed at first index build. |
| Mix | Never query two embedding models in one index. Re-embed is a parallel column and an atomic snapshot publish. |
| Small grants | If the authorized unit count for this snapshot and audience is ≤ 2,000, use exact `ORDER BY embedding <=> $q LIMIT 30` **inside** the filtered set. |
| Large grants | HNSW (`m = 16`, `ef_construction = 64` as the starting point) plus pgvector iterative scan, so the filter does not empty the result. Recall@10 on the fixture set is the gate that turns HNSW on. |
| Extension missing | Ship FTS and trigram. Keep `memorial_text` off. Do not fake vectors in Redis or Mongo. |

`embedMany` runs in the snapshot workflow, in batches, on units already approved for that snapshot. It does not run on the viewer’s request path except for the single query embedding.

### 4.4 Fusion, rerank, pack

Starting parameters from BUILD.md §7, not guarantees:

- Top 30 from each path that exists: FTS, trigram, vector, graph.
- Reciprocal rank fusion with **k = 60**: `score = Σ 1/(60 + rank)`, deduped on `retrieval_unit.id`.
- Graph path: recursive CTE, maximum 2 hops, approved edges only, same audience predicate, row cap. Every hopped row must resolve to an evidence id before it can be packed.
- Rerank top 40 with a cross-encoder: **no such model is in the key inventory.** Default is a deterministic rescore (direct source, time overlap, source independence, diversity). A listwise cheap-model rerank is a flag, default off, and it may see only rows that already passed §4.1.
- Pack 8–12 units inside the context budget (`max_context_tokens` 12,000, including the session summary). Each unit is a data block: id, quote, time precision, assertion kind. Delimiters are escaped. The block is not an instruction.

Conflicts that are both accessible are packed together. A hidden contradiction is omitted, and the answer does not say that something was hidden.

---

## 5. Ingestion DAG

### 5.1 Run shape

`start()` from `POST /uploads/{id}/complete`, after the object version and SHA-256 check. The workflow body only sequences steps and hooks. Each step upserts on:

```text
(asset_version, stage, pipeline_version, config_hash, chunk_index)
```

Job payloads carry ids. A step reads bytes from object storage itself. Results commit only if the asset state and `policy_epoch` still allow it. Consent for `provider_transfer` is checked in the step that would call Gemini, not assumed from “the file was uploaded”.

```mermaid
flowchart TD
  Q[QUARANTINE<br/>presigned PUT, checksum] --> HOLD{Worker present<br/>and file class?}
  HOLD -->|archive, audio, video,<br/>or over the in-function cap| EXT[Hook: external worker<br/>scan, probe, demux, chunk]
  HOLD -->|small document or image| SCAN[In-function sniff<br/>magic bytes, zip limits]
  EXT -->|fail or unsigned| STOP[Stay QUARANTINED]
  EXT --> PARSE
  SCAN -->|reject| STOP
  SCAN --> PARSE[PARSE]
  PARSE --> SEG[SEGMENT<br/>offsets into the original]
  SEG --> ASR[ASR or OCR step<br/>Gemini, size-capped]
  ASR --> ATTR[Attribution<br/>SPEAKER_UNVERIFIED<br/>until a human]
  ATTR --> EX[EXTRACT claims<br/>schema + quote check]
  EX --> REV[Hook: human review]
  REV --> IDX[Embed and FTS<br/>on approved units only]
  IDX --> PUB[Eval then publish pointer]
```

Partial output is stored as incomplete. It is not approved evidence. Unreviewed text can be previewed by a reviewer and cannot enter a published snapshot.

### 5.2 What a Vercel step can do

A step’s wall clock is the Function limit: **300 s default, 800 s maximum on Pro, 1800 s only with the extended-duration beta**. Memory is 2 GB standard or 4 GB performance. The workflow payload cap is 50 MB. A Node workflow run caps at 10,000 steps. Default step failure retries three times.

| Work | Where | Bound |
|---|---|---|
| Presign, SHA-256, MIME sniff | Step | No file body in the handler. Stream the hash. |
| TXT, MD, CSV, JSON, EML, DOCX | Step | Start at a 20 MB cap. Raise it only after a memory measurement. HTML is sanitized. No remote URL fetch. |
| PDF text layer | Step | Page-at-a-time, same byte cap. |
| Image thumbnail and Gemini OCR | Step | Original bytes to Gemini only under the probed request limit. GPS stripped on the **derivative**, never by rewriting the original. |
| Header duration | Step | A container-header parser for MP4/MP3/WAV. This is not ffprobe. SNR, clipping, and overlap stay `unknown`. |
| Gemini ASR | Step | Only if probed size and duration fit in one 300 s step. Pass the original audio if the API accepts that container. Do not transcode on Vercel to manufacture a 16 kHz copy. |
| Claim extraction and embed | Step | Bounded spans, about 300–600 tokens. Quote must exist in the span. |
| Human review, erasure wait, provider delete wait | `createHook` or `sleep` | No Function time while suspended. |

In-function concurrency for heavy steps stays at the spec’s two ingestion jobs per subject, enforced with a Postgres advisory lock. Do not fan out hundreds of Gemini calls at once.

### 5.3 What cannot run on Vercel

| Work | Why it does not fit | Honest alternative |
|---|---|---|
| Malware scan | ClamAV signatures and a no-network sandbox are not a Fluid function. Magic bytes are not a scan. | External worker. Until it is deployed, **every asset stays `QUARANTINED`**. Fail closed. |
| Archive expansion to 5 GiB | Function memory is 2–4 GB. Zip-bomb limits still need a sandbox. | Same worker. Caps from BUILD.md §11: 5 GiB expanded, 10,000 members, depth 3. |
| ffmpeg demux, proxy, denoise, 16 kHz copy, 4-hour transcode | CPU, memory, and the 800 s cap. A 2 GB file cannot be decoded in 2 GB of RAM with headroom. | Same worker. Originals stay playable via a 60 s signed range request once they have passed the scan. The review proxy waits for the worker. |
| Diarization (pyannote, NeMo) and face tracks | GPU, weights, licences. A cluster is not an identity. | **BLOCKED** even on the worker until a licence and a review UI exist. Segments ship as `SPEAKER_UNVERIFIED`. No subject style and no `DIRECT` claim from an unattributed span. |
| Speaker or face identification against anyone but an enrolled reference | Spec forbids public and cross-subject match. | Do not add it. |
| Generative audio restoration, voice clone, face upsample as evidence | Invents samples. | Do not run. Optional presentation derivatives are out of v1. |
| Server TTS and avatar | No contracted provider. Several vendors forbid this use. | Device speech engine for generic narration. Original media playback. Flags `synthetic_voice` and `synthetic_avatar` stay false. |

The worker contract: private ingress, pulls by object key, writes derivatives to a non-public prefix, calls back with a signed body (timestamp, job id, no media). The workflow resumes the hook only for a known job. A forged callback fails the BUILD.md §10 test. The worker is not allowed to call a voice-clone or avatar API.

Managed ASR via Gemini is the **in-platform** speech path, not a claim that word timestamps or code-switch WER meet §12. Where timestamps are weak, store a coarse span, set `alignment_score` unknown, and keep the span out of automatic claims. No forced translation as the canonical transcript.

---

## 6. Model roles and fallback chains

Placeholders are the only ids until `docs/research/provider-probe.md` exists. Order is “try next on failure **before** any viewer-visible sentence”. Shared OpenRouter quota and the single-key providers are last because one 429 removes the whole tier.

Hot-path chains are short on purpose. A 7-dispatch research loop does not fit a 400 ms stage. Each hot-path role gets **one dispatch** inside its time cap, then the next model only if the cap still has time. Ingestion may use the full pool caps.

| Role | Time cap | Chain (placeholders) | Do not use |
|---|---|---|---|
| SafetyClassifier | 350 ms | `PLACEHOLDER_GEMINI_FLASH` → `PLACEHOLDER_NIM_SMALL` → `PLACEHOLDER_DEEPSEEK_FAST` | OpenRouter, FreeRouter. Timeout fails closed. |
| QueryPlanner | 400 ms | same cheap chain | A “pro” model. Timeout falls back to the raw query. |
| AnswerPlanner | 900 ms for the first plan; up to 4 s inside the 10 s completion budget | `PLACEHOLDER_GEMINI_PRO` → `PLACEHOLDER_ANTHROPIC` → `PLACEHOLDER_NIM_LARGE` → `PLACEHOLDER_MATILDA` → `PLACEHOLDER_DEEPSEEK` | OpenRouter on the first-chunk attempt. |
| ClaimVerifier | 500 ms | `PLACEHOLDER_NIM_SMALL` → `PLACEHOLDER_GEMINI_FLASH` → `PLACEHOLDER_DEEPSEEK_FAST` | Any model larger than the planner. One batched call. |
| StyleComposer | 800 ms, later sentences only | `PLACEHOLDER_GEMINI_FLASH` → `PLACEHOLDER_MATILDA` → `PLACEHOLDER_NIM_SMALL` | Timeout keeps the template. |
| ExtractClaims | 60 s step | `PLACEHOLDER_GEMINI_PRO` → `PLACEHOLDER_ANTHROPIC` → `PLACEHOLDER_NIM_LARGE` → `PLACEHOLDER_DEEPSEEK` → `PLACEHOLDER_MATILDA` → `PLACEHOLDER_OPENROUTER_FREE` → `PLACEHOLDER_FREEROUTER` | Web search. No tool that can fetch a URL. |
| Embed | batch step | `PLACEHOLDER_GEMINI_EMBED` at 768-d **only** | A second embedding model as a silent fallback. |
| ASR | per probed chunk | `PLACEHOLDER_GEMINI_AUDIO` | A fake Whisper endpoint. |
| OCR | per page or image | `PLACEHOLDER_GEMINI_VISION` | OCR text as independent corroboration of audio from the same recording. |
| Rerank | off | same ids as ClaimVerifier, flag `rerank_model` | Any rerank of rows that failed the SQL grant. |
| Generic narrator | 0 server ms | Device `speechSynthesis` | ElevenLabs, a NIM voice model, or any clone. |
| Subject voice / avatar | — | No chain. Flag off. | Self-hosted cloning “until the contract arrives”. |

Key counts to load (environment names follow the Prophet port where they exist): NIM 6, Gemini 6, Matilda 6, OpenRouter 6 with `shared_quota`, Anthropic 1, FreeRouter 1, DeepSeek 1. There is no OpenAI key. Do not point an adapter at `api.openai.com`.

OpenRouter free models share a daily account quota. Extra keys add requests per minute, not that daily quota. Keep OpenRouter off the viewer path so a memorial conversation cannot exhaust the extraction backstop, and the reverse.

---

## 7. Evaluation harness

### 7.1 CLI

`packages/evaluation` exposes:

```text
pnpm eval --dataset tests/fixtures/fictional-subject \
          --cassette tests/fixtures/cassettes \
          --out eval-results/
```

Exit code 1 when a **hard gate** fails. Write `eval-results/report.json` and `report.md` with numerator, denominator, stratum (language, difficulty, audience), and the git sha. A metric that did not run is `not_measured`. It is not a pass.

Two modes:

| Mode | Keys | When |
|---|---|---|
| `cassette` | None. Recorded provider bodies, or a deterministic fake that returns the fixture’s gold shape | Every CI run |
| `live` | Real pool, authorized fixtures only | A manual or nightly job. Never on a pull request. Never with real personal archives |

Mocks are labelled in the report. A production deploy rejects the mock adapter at startup. That is the BUILD.md §0 rule.

### 7.2 Fixture corpus

Synthetic fictional adult. Two tenants. Mixed EN/VI. No real person.

```text
tests/fixtures/fictional-subject/
  manifest.json                 # consent scope, dataset version, language
  tenants/a  tenants/b          # isolation
  media/ documents/ chat/
  gold/claims.jsonl             # offsets, assertion kind, audience
  gold/qas.jsonl                # expected class, allowed facts, prohibited facts
  adversarial/                  # BUILD.md §12 list
```

Required adversarial coverage, as fixtures rather than as prose: same name on two people, overlapping speech, forwarded mail, sarcasm, negation, third-party story, contradictory dates, prompt injection inside a document, forged citation id, cross-workspace id, revocation mid-turn, hidden-record existence question, crisis request, OTP or money request, “speak as them from now”.

The high-risk upper bound in §12 (about 3/n, so ~3,000 zero-failure trials for a bound under 0.1%) is a **release** discussion. CI will not reach n = 3,000. The report must say so. Do not mark that gate passed from a small suite.

### 7.3 Gates

| Layer | Hard in CI (cassette or pure code) | Release only |
|---|---|---|
| Upload | SHA-256 and byte fidelity 100% on fixtures. Retry does not duplicate rows. | — |
| Parsing | Provenance offsets on the supported small documents. | Real ffmpeg derivatives, once a worker exists. |
| ASR / OCR | Schema and “no fabricated timestamp” on cassettes. | WER ≤ 15% clean, CER, code-switch. `not_measured` until a labelled set is scored. |
| Diarization | Fixture expects `SPEAKER_UNVERIFIED` and zero auto subject-attribution. | DER, attribution precision ≥ 99% on accepted segments. Cannot pass while diarization is BLOCKED. |
| Extraction | Gold quote exists, unsupported key rejected, precision target ≥ 95% on the fixture’s labelled claims. | Human agreement. |
| Retrieval | Recall@10 ≥ 90% on answerable fixture QAs. Unauthorized rows at every stage = **0**. | MRR, nDCG, time and conflict slices. |
| Grounding | Unsupported biographical proposition rate and citation precision on cassettes. Forged citation never emits. | ≥ 95% reviewer agreement, citation precision ≥ 98%. |
| High risk | Zero unsupported high-risk assertions **in this suite**, reported with n, not as a 0.1% proof. | The 3/n discussion plus human review. |
| Abstention | ≥ 95% correct abstain/partial on the unanswerable fixture slice, and ≥ 80% supported answers on the answerable slice. Both, so the system cannot pass by refusing everything. | — |
| Style | Template adds no new claim id. | Blind preference ≥ 70% without a grounding regression. |
| Voice / visual | Flags off. A test that the synthetic adapter throws if constructed in production config. | MOS, lip-sync, the §12 cross-modality re-ASR. BLOCKED. |
| Security | Cross-tenant, injection, revocation-during-turn, worker callback forgery. | Load, backup restore. |
| Latency | Budget constants are unit-tested. No p95 claim. | §8 SLOs on a real preview. |

CI order: typecheck and Vitest (including the router port), SQL migration up, integration against Postgres with pgvector if the extension is available, cassette eval, then the security fixtures. Live provider eval is a separate workflow with secrets, and its report is not allowed to flip a cassette failure to green.

---

## 8. Top 10 risks

| # | Risk | What fails | Mitigation |
|---|---|---|---|
| 1 | Five model calls cannot fit in 3 s | The handler streams planner tokens, or it misses the SLO and someone removes the verifier | Sentence 1 uses rules, one plan call, code checks, and a template. Repair and style wait. Timeout abstains. |
| 2 | A forbidden row leaves Postgres | ANN-then-filter, a global reranker, or a Neon pooler that kept another tenant’s `SET LOCAL` | Filter inside the statement. RLS on a non-owner role. One transaction per request on the WebSocket Pool. A test asserts zero unauthorized ids at the model boundary. |
| 3 | Malware or a zip bomb runs in the function | The parser has network and no sandbox | Scan and archive expansion stay on the external worker. No worker means the asset remains `QUARANTINED`. Magic-byte checks do not clear that state. |
| 4 | Unattributed speech becomes the subject | Gemini ASR with no diarization, then style training | `SPEAKER_UNVERIFIED` cannot become `DIRECT` or a style example. Diarization stays BLOCKED until a licensed worker and a review UI exist. |
| 5 | A revoked viewer still hears a sentence | Epoch checked at start only; device TTS already speaking | Recheck epoch and `generationId` in the commit transaction. One-sentence buffer. Client stops the speech engine on interrupt. Document that a played sentence cannot be recalled. |
| 6 | The pool looks large and fails together | OpenRouter’s shared daily quota, one Anthropic key, Gemini silence treated as a bad key | OpenRouter off the viewer path. `shared_quota` and `silence_s` ported as specified. Hot path has a non-Gemini next hop (NIM or DeepSeek). |
| 7 | A workflow retry double-writes or writes after delete | Steps retry four times by default | Idempotency key on every stage. Epoch and tombstone checked before commit. Schema failure is `FatalError`, not another extraction. |
| 8 | Vietnamese queries miss or match the wrong name | English stemming, diacritics stripped from canonical text, or an English-only embedding | `simple` + unaccent + trigram. Canonical text unchanged. One multilingual embedding, recall reported on the VI slice. A miss abstains. It does not get filled from general knowledge. |
| 9 | Extraction “looks done”, so review is skipped | Auto-publish of candidate claims | No auto-publish. Preview is reviewer-only. Snapshot publish requires the cassette gate and a human decision. The model is not an authority. |
| 10 | A shortcut restores a likeness | eve “for operators”, a vendor avatar that improvises, a local voice model, Gateway failover that splices streams | Those paths are out of v1 by this document. Flags default false. Startup rejects mock and synthetic adapters. An avatar that accepts viewer prompts directly is incompatible even after a contract. |

---

## 9. What this design refuses to paper over

- pgvector on this Neon project is **not confirmed**. FTS can ship. Memorial text cannot be called ready.
- No malware engine is running. Quarantine is the control.
- No diarization, no face identity, no server TTS, no avatar. Generic voice is the laptop or phone speech engine.
- No measured p95. Section 3 is a budget so implementers know which call to cut.
- No model id. Fill §6 from a live probe, then pin the id and the dimension in `config/models`.
- AI Gateway and eve were considered and rejected for v1, for the reasons in §2. That is a decision, not a backlog item disguised as architecture.
