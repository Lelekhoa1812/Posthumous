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
| Vercel | CLI 54.6.1, team `lelekhoa1812s-projects`; project `posthumous` `prj_m8dnDFtPP0X6rFH1JyuHKmnm92cO`; root `apps/web`; Node 22.x; region `cle1`; Hobby | project API + preview `/api/health` and `/api/ready` |

## Tasks

| ID | Task | Depends | Status | Files | Verification |
|---|---|---|---|---|---|
| B00.1 | Monorepo, pinned toolchain (pnpm 10.34.7, Node ≥22, TS 5.9.3, Next 16.4.6) | — | VERIFIED | `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json` | `pnpm install` OK |
| B00.2 | Forward-only checksummed migrations 0001–0017 | B00.1 | VERIFIED | `packages/db/migrations/*`, `src/migrate.ts` | `pnpm db:migrate` (direct endpoint) applied 11 on production and test branches; re-run reports up to date |
| B00.3 | RLS roles, policies, scoped transactions | B00.2 | VERIFIED | `0006_rls.sql`, `0007_can_see_membership.sql`, `packages/db/src/index.ts` | `pnpm --filter @posthumous/db test:integration` → 12/12 pass (test branch) |
| B00.4 | Typed schema (kysely-codegen) | B00.2 | VERIFIED | `packages/db/src/types.ts` | 54 tables generated (`pnpm --filter @posthumous/db codegen`); `tsc` clean |
| B00.5 | ADRs and threat model | — | VERIFIED | `docs/adr/0001–0005`, `docs/security/threat-model.md` | reviewed against BUILD.md §2, §10, §14 |
| B00.6 | Contracts (Zod) + limits/policies config | B00.4 | VERIFIED | `packages/contracts`, `config/limits.yaml`, `config/policies.yaml` | `cd packages/contracts && npx vitest run` → 215/215 (enums cross-checked against DB CHECKs); commit `5755051` |
| B00.7 | Health/readiness endpoints | B00.3 | IN_PROGRESS | `apps/web/src/app/api/{health,ready}` | — |
| B00.8 | CI (secret scan, typecheck, unit, migrations, integration on test branch) | B00.6 | VERIFIED | `.github/workflows/ci.yml` | GitHub Actions run 46550213157 green: `checks` + `integration` (migrate test branch, db/runtime/router-Redis live; storage/telemetry skip without secrets) |
| B00.9 | Synthetic fixture generator (fictional adult subject, mixed media, two tenants) | B00.6 | VERIFIED | `packages/evaluation` | `cd packages/evaluation && npx vitest run` → 14/14; 24 fixtures, 61 EN + 61 VI eval questions, malicious set; idempotent two-tenant seed on test branch; commit `5755051` |
| T1.1 | Key-pool router port with Redis-shared health; Prophet role plans (ADR 0006) | B00.1 | VERIFIED | `packages/router` | `cd packages/router && npx vitest run` → unit 49/49, Redis 4/4; `ROUTER_LIVE_SMOKE=1` live `slm` role → schema-valid claims from NIM; commit `2ada3e7` |
| T1.3 | Durable turn ledger (Prophet runtime port): idempotent accept, Redis lease + Postgres fence, step replay, OUTCOME_UNKNOWN, epoch/generation-checked commit, session event seq | B00.3 | VERIFIED | `packages/runtime`, `0008_turn_ledger.sql`, `0009_epoch_lock.sql` | `cd packages/runtime && npx vitest run` → unit 3/3, integration 15/15 (Neon test branch + Upstash), commit `85c67ed` |
| T1.2 | Live provider probe and model selection | — | VERIFIED | `scripts/probe/providers.mjs`, `docs/research/provider-probe.md`, `docs/adr/0006-model-selection.md` | `pnpm probe:providers` (2026-12-01); owner confirmed choices via AskQuestion |
| T2.1 | Object storage layer (multipart, checksum, CORS, lifecycle) | B00.2 | VERIFIED | `packages/storage` | `pnpm --filter @posthumous/storage test:integration` → 6/6; `configure` read-back: expiry only on `quarantine/`, `exports/`, `test/` |
| T2.2 | Mongo telemetry (metadata-only, validators, TTL) | — | VERIFIED | `packages/telemetry` | `pnpm --filter @posthumous/telemetry test:integration` → 3/3 |
| B01.1 | Neon Auth sign-in, account mapping, route protection | B00.3 | VERIFIED | `apps/web/src/lib/auth`, `src/proxy.ts` | curl: sign-up/sign-in 200, `/app` 307 unauthenticated → 200 with session, one `accounts` row; `next build` OK |
| B01.2 | ABAC decision, lifecycle state machines, consent fold | B00.6 | VERIFIED | `packages/core` | `cd packages/core && npx vitest run` → 119/119; default deny; subject machine matches the SQL guard: `cd packages/core && npx vitest run --dir test/integration` → 72/72 (from, to) pairs agree on the Neon test branch; commit `5755051` |
| B01.3a | Governance enforcement in the database: role-scoped RLS, consent fold, one-way grants/memberships, two-reviewer activation quorum, lifecycle guard, epoch bump + session suspension on every authority change | B00.3 | VERIFIED | `0010_governance.sql`, `packages/db/test/integration/governance.test.ts`, `packages/runtime/test/integration/revocation.test.ts` | governance 15/15, RLS 12/12, runtime 21/21 incl. 5 commit-vs-revoke races (revocation never fails); commit `ca14625` |
| B01.3b | Workspace/subject/invite/grant/consent API services (`/api/v1`) with idempotency and audit | B01.2, B01.3a | DONE | packages/services/** | `pnpm --filter @posthumous/services test` 7 pass; `test:integration` 9 pass (NEON test branch) |
| B01.4 | Email one-time-code step-up for privileged actions | B01.1 | PENDING | — | — |
| B02 | Archive ingestion: resumable upload, quarantine, parsers, Workflow jobs, asset UI, original playback, guided capture | B01 | PENDING | — | — |
| B03 | ASR/OCR (Gemini), segments, human review, lineage | B02 | PENDING | — | — |
| B04 | Claims, events, contradictions, style, embeddings + FTS, snapshots, publish gate | B03 | IN_PROGRESS | `packages/memory/src/**` (stories, segment, extract, validate, edges, review, compile, snapshot, publish), `packages/services/src/memory.ts`, `0016_embedding_models.sql`, `0017_contributor_story_insert.sql`, `packages/router/src/embed.ts`, `docs/adr/0009`, `docs/adr/0010` | Text-first path verified (commit `571a4c5`): memory unit 22/22; `MEMORY_LIVE=1` pipeline on the test branch passed twice: 3 fixture letters → 21 claims, 0 rejected, quotes = exact slices, garden injection not followed, 24 units with 2048-dim NIM vectors, epoch 4 → 5 on publish; 0016 + 0017 applied on production and test. Open: audio/OCR sources (B02/B03), tombstone on restrict, embedding copy-forward, unit sensitivity (0018 in progress) |
| B05 | Grounded text turns: retrieval, planner, verifier, citations, sessions, activation review | B04, T1.1 | IN_PROGRESS | `packages/answer/src/retrieve/**`, `packages/evaluation/src/eval/**`, `packages/evaluation/fixtures/public-record/borman/**`, `docs/quality/definition-of-done.md` | Commit `4521bba`: retrieve unit 13/13, integration 6/6 (leak tests on every path); eval harness 33/33 with Wilson bounds and hard gates; Borman suite 107 QAs. **Fails MR-8**: local retrieve p50 4,349 ms vs 180 ms p95 (round trips to us-east-2; fix in progress). Commit `172923c`: safety routing, planner, verifier, entailment, style, envelope and turn runner; answer unit 129/129 in a clean worktree; live smoke (NIM `nemotron-3-ultra-550b`) kept facts on exact quotes. **Fails latency**: plan p50 7.8 s, p95 15 s; style and thinking entailment time out (model bench in progress). ADR 0010/0011 answer rules, deixis framing and existence parity in progress. Live eval adapter not wired, so every B gate reads `not_measured` |
| B06a | Speech core: Scribe STT pool, Fish Audio + ElevenLabs clone/TTS adapters with per-key cooling, WAV validation and speech metrics, round-trip quality gate, usage ledger (ADR 0007 amendment 1) | B00 | VERIFIED | `packages/voice`, `0012_voice.sql`, `0014_voice_quality.sql`, `packages/router/src/redact.ts` | `pnpm --filter @posthumous/voice test` → 31/31; router 51/51 |
| B06b | Voice services: terms confirmation, sample upload with server validation + Scribe transcript, clone + strict round-trip gate, preview (fixed lines only), activate/suspend/delete at provider | B06a, B01.3b | VERIFIED | `packages/services/src/voice.ts`, `packages/contracts/src/voice.ts`, `packages/storage/src/bytes.ts` | `cd packages/services && npx vitest run test/integration/voice.test.ts` (live Fish, Scribe, Neon S3, Neon test branch) → 4/4: clone APPROVED with mean token error ≤ 0.10, preview audio, ACTIVE, provider `GET /model/{id}` 404 after delete, ledger rows for stt_batch/voice_clone/tts/voice_delete |
| B06b.1 | Voice reconciler: interrupted builds fail as `build_interrupted` after 20 min with provider cleanup by saved reference or a Fish label sweep (clone labels carry the replica id's random tail); unconfirmed deletions finish after 2 min; rows the provider still holds stay in DELETING; Vercel schedule every 15 min | B06b | VERIFIED | `0015_voice_reconcile.sql` (worker-only `app.stale_voice_replicas`), `packages/services/src/voice-reconcile.ts`, `packages/voice/src/{clone,providers/fish}.ts`, `apps/web/src/app/api/internal/voice-reconcile/route.ts`, `apps/web/vercel.ts` | `cd packages/services && npx vitest run test/integration/voice-reconcile.test.ts` (Neon test branch, no speech keys) → 5/5; voice unit 34/34 (sweep scoping, label prefix); 0015 applied on production and test |
| B06c | Posthumous memorial path: owner death attestation, `open_posthumous` edge, owner-steward ABAC (ADR 0008) | B01.2, B01.3a | VERIFIED | `0013_posthumous.sql`, `packages/core/src/{transition,abac}.ts`, `packages/services/src/posthumous.ts`, `docs/adr/0008-posthumous-owner-activation.md` | core 130/130 (machine 117 legal edges, 11 ADR 8 ABAC cases); `packages/db` posthumous integration 4/4; services voice integration covers attest → open → ACTIVE_MEMORIAL with epoch bump and the unattested refusal |
| B06d | Cloner portal and listener voice session UI (voice-first playback, captions, AI label) | B06b, U1 | PENDING | — | — |
| B06e | Idiolect profile (phrases, fillers, address terms, tempo) feeding answer style and TTS speed | B04, B06b | VERIFIED | `packages/memory/src/idiolect/**`, `docs/adr/0010` §3 | Commits `1a993d6`, `504e40f`: idiolect unit 9/9 (signature phrase needs ≥ 5 uses across ≥ 3 segments, hidden phrases never offered), integration on the test branch (persona build with job role, approval with epoch bump and audit). Answer-side use of the style guide is part of B05 |
| B07 | Visual: original video | B05 | PENDING | — | synthetic avatar BLOCKED (ADR 0005) |
| B08 | Export, erasure DAG, quota ledger, ops UI, restore proof | B01–B05 | PENDING | — | — |
| B09 | Vercel staging (cle1), observability, runbooks, smoke, release report | all | PENDING | — | — |
| V1 | Vercel architecture: project (root `apps/web`, `cle1`), env vars per environment, Workflow jobs, outbox drain schedule, data resources wiring, `docs/architecture.md` | B00 | VERIFIED | `apps/web/vercel.ts`, `apps/web/workflows/ingest-asset.ts`, `apps/web/src/app/api/internal/**`, `src/proxy.ts`, `0011_outbox_drain.sql`, `docs/architecture.md`, `.vercelignore` | Clean worktree: frozen install, typecheck, unit 403, web build (1 workflow, 3 internal routes), web integration 6/6, db integration 27/27; preview `/api/health` + `/api/ready` ok (Postgres, Redis, S3, Mongo); 0011 applied to production (worker-only execute). Preview shares Redis/S3/Mongo, auth and cron secrets with production; ADR 0011 §4 orders the split (in progress). Preview sits behind Vercel Authentication (`all_except_custom_domains`) |
| U1 | Design system and screens to BUILD.md §9 UX acceptance, built with the impeccable and design-taste-frontend skills; visual verification at 1440/1024/768/390 | B01.3b | IN_PROGRESS | DESIGN.md (Candlelight at dusk), `src/styles/tokens.css`, `src/components/landing/**` (R3F lantern hero, no play control, context-loss fallback), `src/components/app/**` (night rail without account email, flame monogram, memorial hero with one next action, step path, home cards with one status line, full-height talk room without a dead microphone), `src/components/voice/**` (one-column voice studio, quality in words), `src/lib/memorial-labels.ts` (status sentences), `src/components/ui/**`, `src/app/auth/**`, `src/lib/i18n/messages.ts` (banned words removed), `public/landing/**` + CREDITS.md | Screens read at 1440/1024/768/390 via `node scripts/ui/capture.mjs <round>` and `node scripts/ui/hero.mjs <round>` (rounds r8–r10b, A2-a…A2-d, V2-a, L2-e); voice section hidden from listeners; contrast and focus rings raised on auth, fields and voice captions; tsc + eslint clean; open: auth EN/VI, design-taste gate, server html lang, voice-first talk once B05 lands |

## Blockers (external)

| Blocker | Affects | Remediation |
|---|---|---|
| No malware scanner or media worker on Vercel | B02 promotion out of quarantine, B03 transcode/diarisation | Deploy an external scan/media worker with a signed callback contract |
| Neon Auth has no MFA | Production activation, privileged actions | Email one-time-code step-up now; real second factor before production |
| No identity/death/executor verification service | Memorial activation | Manual two-approval authority case; production activation BLOCKED |
| No avatar provider contract | B07 synthetic avatar | ADR 0005 exit criteria (voice resolved by ADR 0007 amendment 1) |
| Shared SMTP dev-only | Real-user sign-up | Configure custom SMTP in Neon Auth |

## Residual risks

See `docs/security/threat-model.md` §"Residual risks".
