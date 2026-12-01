# Preview store isolation (ADR 0011 §4)

Status: in progress (2026-12-01). Owner decision: `split_now`.

This document lists every deployed store and Vercel environment variable **by name and host only**. It has no secret values.

## Vercel environment variables (by target)

| Name | Production | Preview | Notes |
|---|---|---|---|
| `NEON_POSTGRES_URL` | Yes | Yes (separate value) | Preview pooler host should be the Neon `test` branch |
| `NEON_POSTGRES_URL_TEST` | — | — | Local and CI only |
| `NEON_POSTGRES_URL_DIRECT` | — | — | Migrations only |
| `NEON_POSTGRES_TOKEN` | — | — | Operator scripts only |
| `MONGODB_APP_URI` | Shared | Shared | `posthumous.zqa5sol.mongodb.net` |
| `MONGODB_DB` | `posthumous` (target split pending) | `posthumous_preview` (target) | Split via preview-only target value |
| `UPSTASH_REDIS_REST_URL` | Shared | Shared | `welcomed-tadpole-231784.upstash.io` |
| `UPSTASH_REDIS_REST_TOKEN` | Shared | Shared | Same database today |
| `AWS_ENDPOINT_URL_S3` | Shared | Shared | Provider: **Neon object storage** (`*.storage.c-8.us-east-2.aws.neon.tech`) |
| `AWS_REGION` | Shared | Shared | `us-east-2` |
| `AWS_ACCESS_KEY_ID` | Shared | Shared | Same bucket credentials |
| `AWS_SECRET_ACCESS_KEY` | Shared | Shared | Same bucket credentials |
| `NEON_AUTH_BASE_URL` | Shared | Shared | `ep-purple-waterfall-bdagstvy.neonauth.c-8.us-east-2.aws.neon.tech` |
| `NEON_AUTH_JWKS_URL` | Shared | Shared | Same host |
| `NEON_AUTH_COOKIE_SECRET` | Shared | Split pending | Preview-only value target |
| `CRON_SECRET` | Shared | Split pending | Preview-only value target |
| `STORE_SCOPE` | `production` (target) | `preview` (target) | Non-secret scope guard |
| `NVIDIA_NIM_API_KEY_1`…`6` | Shared | Shared | Router pool |
| `GEMINI_API_KEY`, `GEMINI_API_KEY_1`…`6` | Shared | Shared | Router pool |
| `OPEN_ROUTER_API_KEY_1`…`6` | Shared | Shared | Router pool |
| `FISH_AUDIO_API_KEY_*` | Not on Vercel | Not on Vercel | Local only; slot **9** reserved for Preview when deployed |

Local `.env` has **no** `NEON_API_KEY`, Upstash management keys, or Atlas Admin API keys (77 names scanned).

## Runtime stores the app touches

| Store | Config entry | Preview isolation state |
|---|---|---|
| Postgres | `NEON_POSTGRES_URL` via `@posthumous/db` | **Split** (Preview uses test branch on Vercel) |
| Redis (router) | `UPSTASH_REDIS_REST_*`, keys `rt:{namespace}:…` | **Shared** database; namespace derives from `STORE_SCOPE` |
| Redis (voice) | Same Upstash URL, keys `vx:{namespace}:…` | **Shared** database; namespace derives from `STORE_SCOPE` |
| Mongo telemetry | `MONGODB_APP_URI`, `MONGODB_DB` | **Shared** cluster; DB name split via `MONGODB_DB` + code guard |
| Object storage | Neon S3-compatible API | **Shared** bucket; preview writes forced under `test/` or `preview/` prefix |
| Neon Auth | `NEON_AUTH_*` in `apps/web/src/lib/auth/server.ts` | **Shared** Auth endpoint; cookie secret split pending |
| Cron / internal | `CRON_SECRET` in `apps/web/src/proxy.ts` | Split pending |
| Fish Audio | `FISH_AUDIO_API_KEY_{1..9}` via `packages/voice/src/keys.ts` | Not deployed on Vercel yet |

## Code guards (`STORE_SCOPE`)

- Package `@posthumous/store-scope`: `preview` \| `production`, must match `VERCEL_ENV` on Vercel.
- Mongo database name derives from scope (`posthumous_preview` vs `posthumous`).
- Voice Redis namespace derives from scope (not raw `VERCEL_ENV`).
- Storage writes: preview keys must start with `test/` or `preview/`; production refuses those prefixes.
- Web `/api/ready` loads `apps/web/src/lib/store-guard.ts` at startup.

## Vercel CLI note (2026-12-01)

The Vercel CLI (54.6.1) refuses non-interactive `vercel env add … preview` without a Preview Git branch. Use the REST API instead (`POST /v10/projects/{id}/env` with `target: ["preview"]` and no `gitBranch`), with the value generated inside the script and never printed.

Done on 2026-12-01 through the API: Preview has its own `CRON_SECRET` and `NEON_AUTH_COOKIE_SECRET` (new random values), `MONGODB_DB=posthumous_preview` and `STORE_SCOPE=preview`. Production keeps its values and `STORE_SCOPE=production`.

Readiness checks Mongo write rights on the scoped database. Preview `/api/ready` reports `mongo: false` until step 2 below is done. That red check is correct.

Every push to `main` deploys Production through the Git integration. Deploy Preview from a clean worktree at `HEAD`, so uncommitted work from other sessions is not uploaded.

## Owner console steps still required

1. **Upstash**: Create a second free Redis database for Preview. Add preview-only `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` on the Preview target. Remove the shared values from Preview only.
2. **MongoDB Atlas**: Create database user scoped to `posthumous_preview` only (readWrite on that database). Set preview-only `MONGODB_APP_URI` for that user. Remove shared app URI from Preview.
3. **Neon Auth**: Confirm whether Auth is per branch or per project. If per branch, set preview-only `NEON_AUTH_BASE_URL` and `NEON_AUTH_JWKS_URL` for the test branch in the Neon console. Remove shared values from Preview.
4. **Neon object storage**: Create scoped credentials limited to `test/` and `preview/` prefixes (if the Neon console supports it). Remove shared `AWS_*` keys from Preview.
5. **Fish**: When voice keys go to Vercel, set `FISH_AUDIO_API_KEY_9` on Preview only. Do not set that slot on Production.