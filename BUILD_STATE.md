# BUILD_STATE

Persistent execution state for `research/BUILD.md` (adapted by `docs/adr/`). Statuses: `PENDING | IN_PROGRESS | BLOCKED | VERIFIED`. A task is VERIFIED only with a reproducible command and its observed result.

- Deployment posture: staging synthetic pilot, fictional demo subject only (owner decision, 2026-12-01).
- Region: Vercel `cle1`; Neon, Neon object storage and Upstash in us-east-2.
- Last updated: 2026-12-01.

## Environment facts (verified 2026-12-01)

| Service | Fact | How verified |
|---|---|---|
| Neon Postgres | PG 18.7; vector, pg_trgm, unaccent, pgcrypto, citext available; owner role has BYPASSRLS | psql probe |
| Neon branches | `production` (`br-sweet-scene-bdcssua4`), `test` (`br-purple-tooth-bdbl572p`) for integration tests | `neon branches list` |
| Neon object storage | Bucket `posthumousfiles`, private; versioning no-op; single-PUT SHA-256 enforced; part checksums not echoed; CORS, range, lifecycle accepted | AWS SDK probe |
| Upstash Redis | REST + EVAL work | probe |
| MongoDB Atlas | M0, Atlas 8.0; app user `posthumous_app` readWrite on `posthumous` only; other databases denied | driver probe |
| Neon Auth | Enabled on the production branch; EdDSA JWT, 15 min; no MFA; shared SMTP dev-only | console + docs |
| Vercel | CLI 54.6.1, team `lelekhoa1812s-projects`; project not yet created | `vercel whoami` |

## Tasks

| ID | Task | Depends | Status | Files | Verification |
|---|---|---|---|---|---|
| B00.1 | Monorepo, pinned toolchain (pnpm 10.34.7, Node ≥22, TS 5.9.3, Next 16.4.6) | — | VERIFIED | `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json` | `pnpm install` OK |
| B00.2 | Forward-only checksummed migrations 0001–0009 | B00.1 | VERIFIED | `packages/db/migrations/*`, `src/migrate.ts` | `pnpm db:migrate` applied 9 on production and test branches; re-run reports up to date |
| B00.3 | RLS roles, policies, scoped transactions | B00.2 | VERIFIED | `0006_rls.sql`, `0007_can_see_membership.sql`, `packages/db/src/index.ts` | `pnpm --filter @posthumous/db test:integration` → 12/12 pass (test branch) |
| B00.4 | Typed schema (kysely-codegen) | B00.2 | VERIFIED | `packages/db/src/types.ts` | 54 tables generated (`pnpm --filter @posthumous/db codegen`); `tsc` clean |
| B00.5 | ADRs and threat model | — | VERIFIED | `docs/adr/0001–0005`, `docs/security/threat-model.md` | reviewed against BUILD.md §2, §10, §14 |
| B00.6 | Contracts (Zod) + limits/policies config | B00.4 | IN_PROGRESS | `packages/contracts`, `config/` | — |
| B00.7 | Health/readiness endpoints | B00.3 | IN_PROGRESS | `apps/web/src/app/api/{health,ready}` | — |
| B00.8 | CI (lint, typecheck, unit, migrations, integration on test branch) | B00.6 | PENDING | `.github/workflows/ci.yml` | — |
| B00.9 | Synthetic fixture generator (fictional adult subject, mixed media, two tenants) | B00.6 | PENDING | `packages/evaluation/fixtures` | — |
| T1.1 | Key-pool router port with Redis-shared health | B00.1 | IN_PROGRESS | `packages/router` | — |
| T1.3 | Durable turn ledger (Prophet runtime port): idempotent accept, Redis lease + Postgres fence, step replay, OUTCOME_UNKNOWN, epoch/generation-checked commit, session event seq | B00.3 | VERIFIED | `packages/runtime`, `0008_turn_ledger.sql`, `0009_epoch_lock.sql` | `cd packages/runtime && npx vitest run` → unit 3/3, integration 15/15 (Neon test branch + Upstash), commit `85c67ed` |
| T1.2 | Live provider probe | — | IN_PROGRESS | `scripts/probe/providers.mjs`, `docs/research/provider-probe.md` | — |
| T2.1 | Object storage layer (multipart, checksum, CORS, lifecycle) | B00.2 | IN_PROGRESS | `packages/storage` | — |
| T2.2 | Mongo telemetry (metadata-only, validators, TTL) | — | IN_PROGRESS | `packages/telemetry` | — |
| B01.1 | Neon Auth sign-in, account mapping, route protection | B00.3 | IN_PROGRESS | `apps/web/src/lib/auth`, `src/proxy.ts` | — |
| B01.2 | ABAC decision, lifecycle state machines, consent fold | B00.6 | IN_PROGRESS | `packages/core` | — |
| B01.3 | Workspace/subject/invite/grant/consent services with audit, outbox, epoch | B01.1, B01.2 | PENDING | — | — |
| B01.4 | Email one-time-code step-up for privileged actions | B01.1 | PENDING | — | — |
| B02 | Archive ingestion: resumable upload, quarantine, parsers, Workflow jobs, asset UI, original playback, guided capture | B01 | PENDING | — | — |
| B03 | ASR/OCR (Gemini), segments, human review, lineage | B02 | PENDING | — | — |
| B04 | Claims, events, contradictions, style, embeddings + FTS, snapshots, publish gate | B03 | PENDING | — | — |
| B05 | Grounded text turns: retrieval, planner, verifier, citations, sessions, activation review | B04, T1.1 | PENDING | — | — |
| B06 | Voice: original audio, push-to-talk ASR, generic narration | B05 | PENDING | — | synthetic voice BLOCKED (ADR 0005) |
| B07 | Visual: original video | B05 | PENDING | — | synthetic avatar BLOCKED (ADR 0005) |
| B08 | Export, erasure DAG, quota ledger, ops UI, restore proof | B01–B05 | PENDING | — | — |
| B09 | Vercel staging (cle1), observability, runbooks, smoke, release report | all | PENDING | — | — |

## Blockers (external)

| Blocker | Affects | Remediation |
|---|---|---|
| No malware scanner or media worker on Vercel | B02 promotion out of quarantine, B03 transcode/diarisation | Deploy an external scan/media worker with a signed callback contract |
| Neon Auth has no MFA | Production activation, privileged actions | Email one-time-code step-up now; real second factor before production |
| No identity/death/executor verification service | Memorial activation | Manual two-approval authority case; production activation BLOCKED |
| No voice/avatar provider contract or enrolment consent | B06/B07 synthetic modes | ADR 0005 exit criteria |
| Shared SMTP dev-only | Real-user sign-up | Configure custom SMTP in Neon Auth |

## Residual risks

See `docs/security/threat-model.md` §"Residual risks".
