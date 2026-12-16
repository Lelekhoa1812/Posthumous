# Posthumous deployment architecture

This is the running system on Vercel. ADR 0001 replaces the Python and Temporal sketch in `research/BUILD.md`. A conversational turn is not a workflow. It uses `packages/runtime`.

## System

```mermaid
flowchart LR
  browser[Browser] --> proxy[Next.js proxy]
  proxy --> routes[App Router handlers]
  routes --> actor["withActor / withJob"]
  actor --> pg[(Neon Postgres)]
  routes --> runtime[Turn ledger]
  runtime --> pg
  runtime --> redis[(Upstash Redis)]
  routes --> router[Model router]
  router --> redis
  router --> models[Provider key pool]
  routes --> wf[Workflow ingest-asset]
  wf --> pg
  sched[Schedules] --> drain["/api/internal/outbox-drain"]
  sched --> sweep["/api/internal/lease-sweep"]
  drain --> pg
  sweep --> pg
  routes --> s3[(Neon object storage)]
  routes --> mongo[(Atlas telemetry)]
```

Request path:

1. The browser calls the Next.js app in region `cle1`.
2. `apps/web/src/proxy.ts` checks Neon Auth, except for the public routes it lists.
3. A user request opens Postgres with `withActor`. A durable job opens it with `withJob`. Request code does not use `withOwner`.
4. A chat turn is a row in the turn ledger. The router calls a model with no tools. The reply is stored only with evidence the viewer may see.
5. Asset bytes go to object storage. `ingest-asset` is the only durable workflow. It does not scan files. It stops in quarantine.
6. Two schedules POST the internal routes. Those routes check `CRON_SECRET`, then call narrow database functions as the worker role.

## Data stores

| Store | What it holds | What it does not hold |
|---|---|---|
| Neon Postgres 18 | Workspaces, subjects, evidence, assets, blobs index, uploads, review items, sessions, turns, outbox, workflow job rows, policy epoch | File bytes |
| Neon object storage, bucket `posthumousfiles` | Private object bytes | The index. The `blobs` table is the index |
| Upstash Redis | Router health, cancellation generation, rate limits, quota reservations | Canonical history. Loss is recoverable |
| MongoDB Atlas, database `posthumous` | Operational telemetry through `MONGODB_APP_URI` | Subject content, prompts, transcripts, keys |

The app uses `MONGODB_APP_URI`. It does not use the admin `MONGODB_URI`. The app user is `posthumous_app` with read and write on the `posthumous` database only.

## Tenancy and row security

Postgres is the tenant boundary. Row security is forced. The application role sees one workspace, set by `withActor`. The worker role sees one workspace, set by `withJob` through `app.job_workspace_id()`.

The outbox drain and the lease sweeper must read across workspaces. Row security forbids that for the worker role. Migration `0011_outbox_drain.sql` adds two `SECURITY DEFINER` functions:

- `app.drain_outbox(p_limit)` claims unpublished rows with `for update skip locked`.
- `app.sweep_runtime_leases()` expires sessions and flags stuck turns.

Both functions refuse to run unless `app.job_workspace_id()` is set. They do not use that id as a filter. The route passes a nil workspace id only so `withJob` can set the guard. `EXECUTE` is granted to `posthumous_worker` and revoked from `PUBLIC` and `posthumous_app`. The functions do not select payloads, summaries, or turn text. `last_error` is a short code: `publish_failed` or `retry_exhausted`.

Migration `0015_voice_reconcile.sql` adds `app.stale_voice_replicas(...)` with the same guard and grants. It returns ids and states only. The voice reconciler then works on each row in its own `withJob` scope:

- A build in `PROVISIONING` or `VALIDATING` for 20 minutes becomes `FAILED` with `build_interrupted`. The reconciler first removes the provider voice by its saved reference, or sweeps Fish voices whose title starts with the replica's label prefix.
- If the provider still holds a voice, the row moves to `DELETING` and keeps its reference.
- A row in `DELETING` for 2 minutes becomes `DELETED` only after the provider removal succeeds.

`withOwner` stays on migrations, seeds, and operator scripts. The owner role bypasses row security.

## Object keys

Lifecycle rules live in `packages/storage`. Quarantine and exports expire after 7 days. The `test/` prefix expires after 1 day. Incomplete multipart uploads abort after 1 day. Originals and derivatives do not expire by lifecycle.

| Prefix | Contents |
|---|---|
| `quarantine/{workspaceId}/{uploadId}/{objectId}` | Bytes before a scanner exists. Expires |
| `ws/{workspaceId}/originals/{blobId}` | Accepted original bytes |
| `ws/{workspaceId}/derivatives/{assetId}/{kind}/{pipelineVersion}/{sha256}` | Derived bytes |
| `exports/{exportId}/{segment}` | Export segments. Expires |
| `test/{runId}/...` | Test objects. Expires |

## Durable jobs

| Job | Mechanism | Bound |
|---|---|---|
| Conversational turn | `packages/runtime` ledger. Not a workflow | One turn. Cancel with `cancel_requested` |
| `ingest-asset` | Workflow SDK `workflow@5.8.1`, directory `apps/web/workflows/`. Start with POST `/api/internal/ingest-asset` and `CRON_SECRET` | One upload |
| Outbox drain | Schedule `*/15 * * * *`, jitter 15, POST `/api/internal/outbox-drain` | 60 seconds, 25 rows, attempts under 8 |
| Lease sweeper | Schedule `*/15 * * * *`, jitter 15, POST `/api/internal/lease-sweep` | 60 seconds |

`ingest-asset` steps are idempotent:

1. `verify-upload` checks a completed upload and a stored sha256. An open upload returns `HELD` / `upload_incomplete`. A missing checksum returns `HELD` / `checksum_missing`. A closed asset state returns `HELD` / `state_closed`.
2. `quarantine-hold` finds no scanner, so it fails closed. The asset and the blob stay `QUARANTINED`. One open review item is recorded with reason `no_scanner`. The workflow job row is `POLICY_HOLD`. A second run does not open a second review item.

Marking an outbox row published means this process acknowledged it. No external bus exists yet. The payload stays on the row. Attempts at 8 or more stay unpublished with `last_error` `retry_exhausted`.

The sweeper sets `ACTIVE` sessions with `expires_at` in the past to `EXPIRED`. It sets `cancel_requested` on `PROCESSING` turns older than 10 minutes. It does not write session summaries or turn text.

Schedules are active on production deployments. Vercel does not invoke them for preview deployments. The routes are public URLs and require `Authorization: Bearer <CRON_SECRET>`. A missing or wrong secret returns 401. The secret is at least 16 characters. The comparison is timing-safe.

Hobby schedules cannot be more frequent than every 15 minutes, and jitter is always 15. Do not also set `crons` for these paths. The route would run twice. Path schedules were chosen because the handlers must see `CRON_SECRET`. A private function target cannot read that header.

## Turn ledger

`packages/runtime` owns the turn. Postgres stores the session and the turn, including the fence. Redis stores the short-lived lease and the cancellation generation. A turn in `PROCESSING` that is still running after 10 minutes is flagged `cancel_requested` by the sweeper. The ledger then stops that turn. Unknown history stays unknown. A displayed autobiographical claim cites approved evidence the viewer may see.

## Model router

ADR 0006. Calls go through `@posthumous/router`. The pool acquires a key with a Redis Lua script. The dispatch path does not use the Vercel AI Gateway. Calls have no tools. Output is validated against a schema. Embeddings use NVIDIA NIM `nvidia/nemotron-3.5-embed-1b` at 2048 dimensions, stored as `halfvec`.

`MATILDA_API_KEY_*`, `FREEROUTE_API_KEY`, and `DEEPSEEK_API_KEY` are still in the environment. The default router does not call those providers. `ELEVENLABS_API_KEY_*` is present for a future voice path. Synthetic voice and avatar stay off. ADR 0005. Flags are enforced on the server.

## Regions and function limits

The Vercel project is `posthumous` (`prj_m8dnDFtPP0X6rFH1JyuHKmnm92cO`) on team `lelekhoa1812s-projects`. The team plan is Hobby. Root directory is `apps/web`. Framework is Next.js. Node is 22.x. Fluid compute is on. Install is `cd ../.. && pnpm install --frozen-lockfile`. Git is connected to `Lelekhoa1812/Posthumous`.

Region `sin1` is Singapore, AWS `ap-southeast-1`. Neon Postgres, Neon Auth and Neon object storage sit in `ap-southeast-1` (project `posthumous`, moved there on 2026-12-16, ADR 0014). A turn runs dozens of sequential Postgres statements, so the function sits next to the database. Upstash still sits in `us-east-2` and the Atlas cluster region was not re-checked, so their calls cross regions.

Hobby allows one region, 2 GB memory, 1 vCPU, and a 300 second function maximum. `vercel.ts` sets shorter limits: health 10 seconds, ready and auth 15 seconds, internal maintenance 60 seconds. The route file `maxDuration` matches the internal routes.

## Environments

| Name | Local | Preview | Production | Sensitive |
|---|---|---|---|---|
| `NEON_POSTGRES_URL` | Production branch URL in `.env` | Test branch URL | Production branch URL | Yes |
| `NEON_POSTGRES_URL_TEST` | Tests only | Not set | Not set | — |
| `NEON_POSTGRES_URL_DIRECT` | Owner migrations when present | Not set | Not set | — |
| `NEON_POSTGRES_TOKEN` | Operator scripts | Not set | Not set | — |
| `MONGODB_APP_URI` | App user | Same cluster | Same cluster | Yes |
| `MONGODB_URI`, `MONGODB_USERNAME`, `MONGODB_PASSWORD` | Admin. Not deployed | Not set | Not set | — |
| `MONGODB_DB` | `posthumous` | `posthumous_preview` (target) | `posthumous` | No |
| `STORE_SCOPE` | Not set (local tests default production) | `preview` | `production` | No |
| `UPSTASH_REDIS_REST_URL` | Shared database | Shared (split pending) | Shared | No |
| `UPSTASH_REDIS_REST_TOKEN` | Shared | Shared | Shared | Yes |
| `AWS_ENDPOINT_URL_S3`, `AWS_REGION` | Shared bucket | Shared | Shared | No |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | Shared bucket | Shared | Shared | Yes |
| `NEON_AUTH_BASE_URL`, `NEON_AUTH_JWKS_URL` | Auth | Same | Same | No |
| `NEON_AUTH_COOKIE_SECRET` | Auth | Same | Same | Yes |
| `CRON_SECRET` | Local schedule checks | Same secret | Same secret | Yes |
| Provider keys (`NVIDIA_NIM_API_KEY_*`, `GEMINI_API_KEY*`, `OPEN_ROUTER_API_KEY_*`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, and the unused keys above) | From `.env` | Same | Same | Yes |

Empty key slots in `.env` are not uploaded. Integration tests set `NEON_POSTGRES_URL` from `NEON_POSTGRES_URL_TEST` and unset `NEON_POSTGRES_URL_DIRECT`. They must not open the production branch.

Preview isolates Postgres and sets `STORE_SCOPE=preview`. Code refuses preview runtimes that use the production Mongo database name and forces preview object writes under the `test/` or `preview/` prefix. Upstash Redis, the object bucket, Mongo cluster login, Neon Auth, cron secret, and provider keys are still shared credentials on Vercel until preview-only values land on the Preview target (ADR 0011, `docs/ops/preview-isolation.md`).

## Quotas and what breaks first

Numbers below are the public free or Hobby allowances checked for this project. Paid overage is not enabled.

| Service | Allowance that binds | What breaks first |
|---|---|---|
| Neon Postgres Free | 100 CU-hours per project per month. 1 GB storage per project, 20 GB per account. 10 branches. Scale to zero after 5 minutes, and that cannot be disabled. Autoscaling up to 2 CU. Instant restore up to 6 hours and 1 GB of history. 1 manual snapshot | Compute. A 0.25 CU compute unit left on for a month is about 180 CU-hours, over the allowance. The pool must let compute sleep. The first user-visible failure is a cold start after 5 idle minutes. The next stop is 1 GB of Postgres data |
| Neon object storage | 5 GB per project. No per-request charge. Public network transfer is a shared 5 GB per project per month across Postgres, object storage, and Neon functions | Bytes. Real originals pass 5 GB before they pass the 1 GB Postgres cap. Egress shares the same 5 GB |
| Upstash Redis Free | 250 MB, 500,000 commands per month, 10 GB bandwidth, 10,000 commands per second, one database. No encryption at rest and no IP allow list on the free plan | Commands. Each router acquire runs a Lua script. Chat traffic spends the 500,000 commands before it fills 250 MB |
| Atlas M0 | 512 MB including indexes. Shared RAM and vCPU. 500 connections. 100 operations per second, from the Atlas pricing FAQ. 100 databases, 500 collections. 10 GB in and 10 GB out per 7 days. One free cluster per project. No network peering | Connections, then the 100 operations per second cap. Fluid concurrency can open many Mongo clients. 512 MB is the later stop if telemetry documents grow |
| Vercel Hobby | 300 second maximum duration. One region. 100 deployments per day. 1,000,000 function invocations. 4 CPU-hours of active CPU. 360 GB-hours provisioned memory. 100 GB fast data transfer. 10 GB fast origin transfer. Workflow: 50,000 events per month and 1 GB written. Workflow Data Retained is not available. Schedules at most every 15 minutes | Active CPU and workflow events. A stuck replay or a chatty step burns the 4 CPU-hours. Run history is not a retained product on Hobby. There is no second region |

Order for this product: Neon object storage at 5 GB, then Neon compute hours if the database stays awake, then Upstash commands under chat load, then Atlas connections, then Vercel CPU and workflow events. Hobby has no failover out of `cle1`.

## Failure modes

| Failure | Behaviour |
|---|---|
| No malware scanner | `ingest-asset` completes in `QUARANTINED` with review reason `no_scanner`. It does not throw, so the run does not retry forever |
| Wrong or missing `CRON_SECRET` | The internal route returns 401 and does not touch the database |
| Outbox publish throws | `attempts` increases. `last_error` is `publish_failed`. The payload is not logged |
| Eight failed claims | The row stays unpublished with `last_error` `retry_exhausted` |
| Redis unavailable | The router fails closed. It does not call a model without a key lease. Turns lose their short lease. Postgres remains the record |
| Mongo unavailable | Telemetry for that call is dropped. User data in Postgres is unchanged |
| Neon compute asleep | The next query waits for a cold start. Scale to zero cannot be turned off on the free plan |
| Preview deployment | Postgres is the test branch. Redis, object storage, Mongo cluster, and Auth endpoint still share production credentials; guards reduce cross-prefix and cross-db mistakes |
| Auth proxy and internal routes | `/api/internal` is not in the proxy public list. The scheduler can be redirected to sign-in before `CRON_SECRET` is checked. `src/proxy.ts` is outside this change. Add `/api/internal` to the public routes, and keep the bearer check |
| Workflow callback path | `/.well-known/workflow` is named public, and the proxy matcher still runs on that path. Step dispatch can fail until the matcher excludes it. `src/proxy.ts` is outside this change |
| Schedule jitter | The 15 minute cadence equals Hobby jitter. If a deployment rejects `jitter_exceeds_cadence`, widen the schedule. Do not deploy production to test that |
| Function timeout | Internal routes stop at 60 seconds. Claimed outbox rows already updated stay published. A later run continues from the remaining unpublished rows |
| Secret in logs | Routes log counts and stage codes only. They do not log SQL errors, payloads, or ids |
