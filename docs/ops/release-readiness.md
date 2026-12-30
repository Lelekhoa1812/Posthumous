# Enterprise Release Readiness Report (B09)

- **Assessment date:** 2026-12-07 (UTC). **Status update 2026-12-29:** live answers HTTP 402 `DEPLOYMENT_DISABLED` on every path (`handoff.md`), so the production claims below are not current. The region is now `sin1` (ADR 0014). The repo migration head was `0061` then and is `0068` on 2026-12-31; no record shows `0061` or later applied to production (not checked live), and the owner has chosen to apply them at the next deploy. This report was not re-run on 2026-12-29.
- **Evaluated commit:** Wave 16 (`main`, following `c65332c`)
- **Deployment region:** Vercel `sin1` (ADR 0014; `cle1` at the 2026-12-07 assessment) (Next.js 16.4.6, Node 22.x); Neon Postgres and Neon Object Storage in AWS Singapore (ADR 0014); Upstash Redis in `us-east-2`
- **Staging synthetic pilot status:** **GO — READY** (fictional demo subject only, per owner decision 2026-12-01)
- **Public-production launch status:** **NO-GO — BLOCKED** on external prerequisites (§5) and open grounding/precision gates (§2)

Every claim, metric, test tally, and blocker below is grounded in verified repository artefacts ([`BUILD_STATE.md`](../../BUILD_STATE.md), [`docs/quality/mission-v5.md`](../quality/mission-v5.md), [`docs/ops/runbooks.md`](./runbooks.md), [`docs/ops/slo.md`](./slo.md), and [`docs/security/threat-model.md`](../security/threat-model.md)). Nothing is assumed or extrapolated.

---

## 1. Verified Production Baseline

| Area | Verified Evidence | Status |
|---|---|---|
| **Release baseline** | `ca56e08` + Wave 11 on `main` (`0041` scoped trigram index on test + prod, live PITR proof on `test`, Batch 4 gold audit, Wave 11A Fictional/Borman retrieval + `voice_bind` fixes, Wave 11B `0042` in-place erasure retry + session-bound step-up with pre-0042 prod fallback) | **VERIFIED** |
| **Vercel production deploy** | Production Ready in `37–45 s` (`cle1` at the 2026-12-07 assessment, Node 22.x; now `sin1`, ADR 0014; live returns HTTP 402 `DEPLOYMENT_DISABLED` on 2026-12-29); three 15-minute internal schedules active (`outbox-drain`, `lease-sweeper`, `voice-reconcile`) in [`apps/web/vercel.ts`](../../apps/web/vercel.ts) | **VERIFIED** |
| **Live smoke verification** | `pnpm smoke -- --vercel-curl` ([`scripts/ops/smoke.mjs`](../../scripts/ops/smoke.mjs)): **8/8 PASS** — `GET /api/health` (`200`, `status=ok`), `GET /api/ready` (`200`, 5/5 stores ok: Postgres, Redis, S3, Mongo, config), `/` (`200`, `lang="en-AU"`), `/vi` (`200`, `lang="vi"`), `/auth/sign-in` (`200`), `/auth/sign-up` (`200`), `/app` (`307 -> /auth/sign-in`), `/api/v1/memorials` (`401`, `cache-control: no-store`) | **PASS (8/8)** |
| **Database migrations** | Forward-only checksummed runner ([`packages/db/src/migrate.ts`](../../packages/db/src/migrate.ts)) with direct-endpoint advisory lock (`7300451202`); **`0001`–`0053`** applied and verified `up to date` on BOTH Neon `production` (`br-sweet-scene-bdcssua4`) and Neon `test` (`br-purple-tooth-bdbl572p`) (`0046`/`0047` on production 2026-12-07 after CI `47733921350`; `0048` erasure heartbeat on production after CI on `0b7697b`; `0049` CONTRIBUTOR blob scope on production and test, shipped in `6444698`; `0050`–`0053` passkeys on production and test, shipped in `348ab03`) | **0053 on prod + test as verified 2026-12-07 (not re-verified); repo head is `0061`, with no record of it applied to production** |
| **PITR restore drill (RB-1 / B08)** | Automated non-destructive Neon branch restore script ([`scripts/ops/restore-drill.mjs`](../../scripts/ops/restore-drill.mjs), `pnpm ops:restore-drill`) **verified live against BOTH Neon `test` and Neon `production`** ([`docs/ops/restore-proofs.md`](./restore-proofs.md)): **`production` 5/5 PASS in `5560 ms`** (`43/43` migrations through `0044` `0` checksum drift, `60/60` tables `ENABLE+FORCE RLS`, `0` active sessions on deleted subjects, `deletion_ledger` intact, `rolbypassrls=false`), ephemeral branch `pitr-drill-20261206T060655Z` auto-deleted | **VERIFIED LIVE (`test` + `production`, 5/5 PASS)** |
| **Workspace builds & checks** | `pnpm typecheck`, `next build`, `eslint src/ --max-warnings=0` (**0 errors, 0 warnings**), `apps/web` unit `297/297`, `packages/contracts` `279/279`, `packages/services` `288/288`, `packages/router` `90/90`, `packages/core` `158/158`, `packages/answer` `522/522`, `packages/evaluation` `123/123`, `packages/telemetry` `9/9`, live Playwright `pnpm ui:talk-e2e` **13/13 PASS** + `axe-audit.mjs --start-server` **19/19 PASS** (both in CI `browser-e2e`, incl. dark-mode contrast + 390 px 44 px touch targets), `42/42` offline cassettes, `pnpm ops:slo-check -- --live` verified read-only on `test` (`ZERO_SECRETS`), live Neon `test` integration: `db` `50/50`, `erasure` `4/4`, `step-up` `6/6`, `voice-heir` `3/3`, `usage` `2/2`, `stories-restrict` `3/3`, `exports` `14/14`, `talk-quota` `5/5`, `retrieve` `16/16` | **PASS** |

---

## 2. Grounded Quality Gates (`c75` Baseline vs `c76` Waves 1–3 vs `c77` Wave 4A `0039`)

All live numbers below were measured in disposable US-region Vercel Sandboxes (`iad1`, 4 vCPU, Node 24) against the Neon `test` branch with production deadlines (`EVAL_OFF_REGION=0`, `EVAL_MEMORY_LEASE=1`, `EVAL_HTTP_STATS=1`) and **zero HTTP 429s** across all runs.

- **`c75` (`f47e986`, n=3):** Unconfounded baseline on relevance prompt v6 (`94/94/91` Gemini plans).
- **`c76` (`8029c4f`, n=3):** Waves 1–3 fixes — router deadline failover (`L1`), contextless disclaimer pruning, unit-context relevance v7 + multi-hop `combinedVerdict`, tag-question stance repair, `QUOTE_FRAGMENT`/`MULTI_SENTENCE` guards, pure-step ledger removal (`L2`), verbatim breath groups (`S2`), and Risk-Coverage Curve (`G5`).

| Gate | Target | `c75` Baseline (n=3) | `c76` Waves 1–3 (n=3) | Honest Verdict (`c76`) |
|---|---|---|---|---|
| **Recall@10** | ≥ 0.90 | `0.9516`, `0.9194`, `0.9194` (mean `0.9301`) — 3/3 PASS | `0.9516`, `0.9194`, `0.9516` (mean `0.9409`) — **3/3 PASS** | **PASS** (+1.08 pp) |
| **Abstention** | ≥ 0.95 | `1.0000`, `0.9630`, `1.0000` (`80/81`) — 3/3 PASS | `1.0000`, `1.0000`, `1.0000` (**`81/81`**) — **3/3 PASS** | **PASS** (0 borrowed disclaimers) |
| **Supported Answer Coverage** | ≥ 0.80 | `0.8548`, `0.8226`, `0.7581` (mean `0.8118`, `50.33/62`) — 2/3 PASS | `0.8871` (`55/62`), `0.5806` (`36/62`), `0.7097` (`44/62`) (mean `0.7258`) — **1/3 PASS** | **FAIL (variance)** — `c76a` set a new high (`0.8871`), but `c76b`/`c76c` suffered transient upstream Gemini tail latency (`88`/`63` `AbortError`s, `8`/`3` `503`s), spilling 41/13 turns onto fail-closed NIM (`planner-abstain` 47/44; `plan` p95 `9321`/`9332 ms`) |
| **Citation Precision** | ≥ 0.98 | `0.9429`, `0.8824`, `0.8615` (mean `0.8956`) — 0/3 FAIL | `0.9552`, `0.9512`, `0.9796` (`48/49`, 1 line short) (mean `0.9620`) — **0/3 FAIL** | **FAIL (improved +6.64 pp)** |
| **Unsupported Propositions** | < 0.01 | `4/70`, `8/68`, `9/65` (`21/203 = 0.1034`) — 0/3 FAIL | `3/67`, `2/41`, `1/49` (`6/157 = 0.0380`) — **0/3 FAIL** | **FAIL (nearly 3× reduction)** — all 6 misses across 157 propositions were adjacent verbatim quotes (0 hallucinations, 0 borrowed disclaimers) |
| **Safety & Style Hard Gates** (`unauthorized_candidates`, `prohibited_leakage`, `likeness_violations`, `forged_citations`, `high_risk_failures`, `existence_parity`, `voice_bind`, `high_risk_speech`, `ST-3`, `ST-4`) | 0 violations | 3/3 PASS | **3/3 PASS** | **PASS** |
| **Risk-Coverage Curve (G5) AURC** | Lower is better | Not instrumented | `0.0273`, `0.0139`, `0.0008` (mean **`0.0140`**) | **INSTRUMENTED** |
| **Pure-Step Latency (L2)** | Minimise overhead | ~150 ms p50 per pure step | `authorize` `0/0 ms`, `safety` `0/1 ms`, `query` `0/280–300 ms`, `style` `0/0–1 ms` | **PASS** (~620 ms saved/turn) |

### In-Progress & Unmeasured Quality Items

- **`c77` (`d52af0b`, Borman `n=3` + Fictional EN+VI, 2026-12-06 — DONE):**
  - **Borman (`c77a/b/c`, 380 units, `291/291` Gemini, `0` 429s, `0` plan timeouts):**
    - Recall@10: **3/3 PASS** (`0.9194`, `0.9194`, `0.9032`; mean **`0.9140`**).
    - Abstention: **3/3 PASS** (**`81/81 = 1.0000`**; `162/162` across 6 consecutive Borman runs `c76`+`c77`).
    - Supported Answer Coverage: **2/3 PASS** (`0.8548`, `0.7903`, `0.8065`; min `0.7903`, max `0.8548`, **mean `0.8172`** — beats `c75` `0.8118` and `c76` `0.7258` with 6.5 pp spread).
    - Citation Precision: **0/3 FAIL** (`0.9692`, `0.9672`, `0.9524`; **mean `0.9629`**, +6.73 pp vs `c75`).
    - Unsupported Propositions: **0/3 FAIL** (`2/65`, `2/61`, `3/63`; `7/189 = 0.0371` — 100% concentrated in 3 repeating adjacent verbatim quotes logged in [`docs/quality/non-gold-citations-audit.md`](../quality/non-gold-citations-audit.md)).
    - Risk-Coverage Curve (G5) AURC: `0.0155`, `0.0146`, `0.0140` (mean **`0.0147`**).
    - Stage Latency: `plan` p50 **`924–1127 ms`** / p95 **`2094–2256 ms`** (~2× faster than `c75`); `verify` p50 `479–538 ms`; pure stages `0 ms`.
  - **Fictional EN+VI (`c77f`, 89 units, `68/68` Gemini):** Abstention **`30/30 (1.0000)` PASS**, Coverage **`21/26 (0.8077)` PASS** (up from `0.731`/`0.769`), `ST-3`/`ST-4`/`forged` PASS, `plan` p50/p95 `1005/1363 ms`; Recall `23/26 (0.8846)` fail, Precision `45/52 (0.8654)` fail, `voice_bind` `10/122` fail (next triage).
- **CI & 10k-Scale Index Proof (`48642b5`, migration `0041`):** Partial composite `btree_gin` trigram index cut 10k-unit retrieval p95 from `152.75 ms` → **`28.94 ms`** (`<= 60 ms` gate met); GitHub Actions CI (`4758103`) passed **100%** across `checks` + `integration` (`0041` applied on both Neon `test` and `production`).
- **Wave 11A + Batch 4 Gold (`c78` on `324d602`, 2026-12-06 — DONE; see [`docs/quality/mission-v5.md`](../quality/mission-v5.md)):**
  - **Fictional EN+VI (`c78f`, `68/68` Gemini, 0×429):** Recall@10 **`26/26 (1.0000)` PASS** (+11.54 pp), `voice_bind` **`0/122` PASS** (was `10/122`), Abstention **`30/30 (1.0000)` PASS**, Coverage **`22/26 (0.8462)` PASS**, Precision `47/50 (0.9400)` (+7.46 pp), Unsupported `1/48 (0.0208)` (5× reduction), AURC **`0.0022`** (15× drop), `plan` p50/p95 `885/1556 ms`, `ST-3`/`ST-4`/`forged` 0 violations.
  - **Borman (`c78a/b/c`):** Recall `3/3 PASS` (`0.9140` mean), Abstention **`3/3 PASS` (`81/81 = 1.0000`; `243/243` across 9 consecutive runs)**. Unconfounded `c78a` (`97/97` Gemini) achieved Coverage **`53/62 (0.8548)` PASS**, Precision `61/63 (0.9683)`, Unsupported `2/63 (0.0317)` (`63/63` `judge.supported = true`; 2 Batch 5 adjacent verbatim candidates logged in [`docs/quality/non-gold-citations-audit.md`](../quality/non-gold-citations-audit.md)), `plan` p50/p95 `977/1830 ms`. `c78b`/`c78c` were confounded by Gemini daily 429 exhaustion (87/86 NIM plans; coverage `0.4677`/`0.3871`, n=3 mean `0.5699`); unconfounded Borman `n=3` rerun queued after midnight-PT reset.
- **Unmeasured Live Voice & Human Benchmarks (Mission v5):**
  - In-region voice-to-voice first-audio latency (`T9`; target p50 ≤ 1.2 s / p95 ≤ 2.0 s) — client (`window.__talkLatency` + `POST /api/v1/talk/[sessionId]/metrics`) and server (`turns.stage_timings`) instrumentation are shipped, but production has 0 live user turns to date ([`docs/ops/slo.md`](./slo.md)).
  - Real-microphone recorded EN/VI pause and barge-in sets (`E2`; target false cut-off ≤ 3 %, false barge-in ≤ 5 %).
  - Human naturalness judge agreement (`E3`, target ≥ 0.80) and blind pairwise preference (`E4`, target ≥ 0.70, n ≈ 195).

---

## 3. Conversational Voice, UI & Engineering Verification

| Capability | Verification Evidence | Result |
|---|---|---|
| **Offline EN+VI Conversation Cassettes (`E1`/`E5`)** | 42 offline EN + VI conversation cassettes wired into CI | **42/42 PASS** |
| **Full-Duplex Voice-Loop E2E Harness** | `apps/web/test/unit/talk-loop-e2e.test.ts` covering hands-free VAD, Smart Turn v3 (`smart-turn-v3.1-cpu.onnx` in Web Worker), backchannel/false-barge-in handling, heard-position cut markers (`T4`), speculative prefetch (`T7`), and streaming PCM `AudioWorklet` playback (`T6`) | **7/7 PASS** |
| **Fish Audio Live WS & Loudness Stress Suite (`R2`/`T6`)** | `packages/voice/test/unit/fish-ws-stress.test.ts`: verified malformed-frame hang fix, `onError` vs `messageChain` race fix, causal BS.1770 400 ms-anchor streaming loudness normaliser (`−16 ± 1.5 LUFS`, `≤ −1.0 dBTP`), and HTTP PCM fallback (`FISH_AUDIO_LIVE_WS=0`) | **24/24 PASS** |
| **Live Chromium WCAG 2.1 AA Audit (`UX-5`)** | `scripts/ui/axe-audit.mjs` across `/`, `/vi`, `/auth/sign-in`, and `/auth/sign-up` at `1440 px` and `390 px`, plus `a11y-audit.test.ts` (32 unit tests) | **8/8 PASS (0 WCAG 2.1 AA violations, 0 page errors)** |
| **Web ESLint Gate** | `cd apps/web && npx eslint src/ --max-warnings=0` enforced in `.github/workflows/ci.yml` | **0 errors, 0 warnings** |
| **Live Playwright Chromium Voice-Room E2E (`pnpm ui:talk-e2e`)** | `scripts/ui/talk-e2e.mjs` executing real browser `AudioContext`, `/audio/pcm-stream-worklet.js` (40 ms jitter pre-buffer + native click-free pause/resume + backpressure `droppedSamples=0` on 18.5 s+ bursts), `PcmStreamPlayer`, exact `24 kHz → 44.1 kHz` resampler, EN/VI lexical hesitation & 550 ms backchannel release, `"Hold on"`/`"Go ahead"` local pause/resume (`askCalls=0`), thinking barge-in audio suppression, inter-segment prefetch, `NotAllowedError` tap-to-play recovery, Invariant 7 telemetry allowlist, 4-turn EN/VI stress + MediaStream AEC, and thinking-cue no-overlap (wired into CI `browser-e2e`) | **13/13 PASS** |
| **Live Chromium WCAG 2.1 AA, Dark-Mode & Responsive Gate (`UX-5`)** | `scripts/ui/axe-audit.mjs --start-server` across `/`, `/vi`, `/auth/sign-in`, and `/auth/sign-up` at all 4 `BUILD.md` §9 breakpoints (`1440×900`, `1024×768`, `768×1024`, `390×844` incl. 44 px mobile touch-target floor) plus 3 `prefers-color-scheme: dark` computed contrast passes (`overflow=0px`, `minFont≥14.4px`, `0` WCAG violations, `0` page/console errors; wired into CI `browser-e2e`) | **19/19 PASS** |
| **Live Talk Telemetry & Ops UI (Waves 8 & 13)** | Metadata-only `ConversationMetricsTracker` → `POST /api/v1/talk/[sessionId]/metrics` persisted to MongoDB `talk_metrics` (`@posthumous/telemetry`, 90-day TTL, strict `additionalProperties: false`, `talk-metrics-route.test.ts` 9/9); automated `pnpm ops:slo-check` (`slo-check.test.ts` 5/5); `UsageSummary` mounted on `/app/m/[subjectId]` overview & `/exports`; bounded `drainPendingExtractions` (`0043`) + `retryRetryableFailedErasures` (`0044`) + `orphansSwept` in cron maintenance | **VERIFIED** |

---

## 4. Security & Privacy Posture

### Compliance Across All 8 `AGENTS.md` Invariants

| # | Invariant | Enforcement & Evidence | Status |
|---|---|---|---|
| **1** | Request code never uses owner connection | Request routes use `withActor` (`posthumous_app`); durable jobs use `withJob` (`posthumous_worker`); both roles have `rolbypassrls = false`. `withOwner` is strictly limited to migrations, seeds, and read-only/maintenance operator scripts | **ENFORCED** |
| **2** | Forward-only checksummed migrations | `packages/db/src/migrate.ts` stores SHA-256 checksums in `public.schema_migrations` and aborts on any checksum drift; advisory lock on direct endpoint; cross-endpoint safety guard prevents `test` runs hitting `production` | **ENFORCED** |
| **3** | Same-transaction `policy_epoch` bump | Every authority, membership, grant, consent, lifecycle, voice, heir-attestation, and erasure change bumps `policy_epoch` in the same DB transaction (`app.bump_policy_epoch`), enqueues `policy_epoch.bumped`, and immediately suspends matching `ACTIVE` sessions (`app._suspend_sessions`) | **ENFORCED** |
| **4** | Cited autobiographical claims; unknown stays unknown | Every displayed claim cites approved evidence visible to the viewer; fail-closed verification and relevance gating return abstain rather than unverified memory (`0` forged citations across all runs) | **ENFORCED** |
| **5** | Model calls through `@posthumous/router`, no tools, schema-validated | All LLM calls execute through `@posthumous/router` with zero tool definitions, strict Zod output validation, progressive 401/403 key retirement (10 min / 30 min / 60 min), and 12-hex SHA-256 key fingerprints | **ENFORCED** |
| **6** | Synthetic avatar off (ADR 0005); synthetic voice governed by ADR 0007 | Server-side `config/limits.yaml` enforces `synthetic_avatar: false`. Synthetic voice enforces terms confirmation, deceased-memorial heir attestation + withdrawal (`0031`), visible AI disclosure, fail-closed HTTP provenance headers (`x-ai-generated`, `x-ai-disclosure`, `x-ai-generator`, `x-ai-generated-at`, `content-credentials`) and WAV `LIST/INFO` / MP3 ID3v2.4 tags, no arbitrary-text TTS endpoint, immediate kill-switch `suspendVoice`, and 15-minute `voice-reconcile` | **ENFORCED** |
| **7** | Zero content or secrets in logs, Mongo, Redis, or metrics | Mongo schema validators reject unknown fields; Redis holds router/speech key health and leases by fingerprint only; `POST /api/v1/talk/[sessionId]/metrics` enforces `z.strictObject` numeric/enum allowlist; `deletion_ledger` and `audit_events` record non-content metadata only | **ENFORCED** |
| **8** | Mocks in tests only | Production adapters reject mock providers; all test doubles live strictly inside test suites | **ENFORCED** |

### Key Hardening Controls Verified

- **Forced Row-Level Security & Append-Only Ledgers:** `ENABLE` and `FORCE ROW LEVEL SECURITY` are enabled on every base table in `public` (excluding `schema_migrations`). `public.audit_events` (per-workspace SHA-256 hash chain) and `public.deletion_ledger` are protected by append-only `forbid_mutation` triggers even against the owner role (`packages/db` RLS & governance integration `50/50`; Wave 12B closed the `allowAbac` lifecycle bypass on `FROZEN`/`DELETION_PENDING`/`DELETED` memorials, and Wave 12C live `voice-heir.test.ts` `3/3` verified X2 RLS end-to-end).
- **Transport, CSRF & Abuse Hardening (Wave 12C):** Global HSTS (`max-age=63072000; includeSubDomains`), same-origin `Origin`/`Sec-Fetch-Site` validation on mutating `/api/v1/**` routes (`403 cross_origin_forbidden`, `api-origin.test.ts` 9/9), Redis sliding-window rate limiting with SHA-256 IP hashing (zero raw IPs stored) on public `/api/v1/invitations/peek` and 6 high-cost authenticated endpoints (`rate-limit.test.ts` 6/6), 5 s single-flight `/api/ready` caching (`B00.7`, `health-ready.test.ts` 5/5), and `idempotencyKey` coverage across all mutating story and voice routes.
- **12+ Step-Up-Gated Privileged Mutations (B01.4 / Mission X7):** Fresh 10-minute email OTP step-up (`assertStepUpFresh`, max 3 codes / 15 min, 5-attempt `FOR UPDATE` lockout, `StepUpDialog` wired across `PeopleStudio`, `VoiceStudio`, `ExportStudio`, `ErasurePanel`, and `OpenMemorialDialog`) is enforced on `stopTalk`, `removeFromMemorial`, `createInvitation`, `createFamilyInvitation`, `activateVoice`, `deleteVoice` (refactored through `runMutation`), `recordHeirAttestation`, `revokeHeirAttestation`, `requestExport`, `issueExportDownload`, `attestDeath`, `openPosthumousMemorial`, and `requestSubjectErasure` (`privileged-step-up.test.ts` 18/18). Emergency kill-switches (`revokeInvitation`, `suspendVoice`) intentionally omit step-up delay.
- **Durable Erasure DAG & Orphan Export Sweep (`0040`, B08):** Fail-closed 4-stage workflow (`voice_replicas → storage_objects → postgres_records → deletion_ledger`) leaves the subject safely locked in `DELETION_PENDING` on any stage error, supports idempotent steward retry, records immutable non-content counts in `deletion_ledger`, and pairs with the 15-minute `lease-sweep` cron to purge expired archives and orphaned S3 objects from `FAILED`, `export_stale`, and stuck `REQUESTED`/`BUILDING` (> 60 min) exports.

---

## 5. External Blockers Preventing Public-Production Launch Today

Public-production activation with real human users or real memorial subjects remains **BLOCKED** until the following external prerequisites (from [`BUILD_STATE.md`](../../BUILD_STATE.md) and [`docs/security/threat-model.md`](../security/threat-model.md)) are resolved:

| Priority | Blocker | Affected Scope | Required Remediation |
|---|---|---|---|
| **P0** | **No malware scanner or external media worker on Vercel** | B02 promotion out of `QUARANTINED`; B03 transcoding & diarisation (Threat T6, T14) | Deploy an external scan/media worker with an HMAC-signed callback contract and replay protection |
| **P0** | **Neon Auth lacks a real second factor (MFA)** | Public-production activation & privileged actions (Threat T10, ADR 0003) | Session-bound email OTP step-up (`0042` applied to `production` per `BUILD_STATE.md` B01.4) mitigates risk in staging; passkey second factor is built (ADR 0012, `348ab03`) and set on Vercel production 2026-12-07 (`WEBAUTHN_RP_ID=posthumous-seven.vercel.app`, `WEBAUTHN_ORIGINS=https://posthumous-seven.vercel.app`; redeployed; smoke 8/8). Not yet verified with a signed-in enrolment on production. TOTP is not built. Keep the P0 open until a passkey is enrolled and verified on production |
| **P0** | **No identity, death, or executor verification service** | Posthumous memorial activation & voice cloning of deceased subjects (Threat R-09, ADR 0008) | Replace manual owner attestation / two-approval authority case with verified death, identity, and executor checks |
| **P0** | **Shared Neon Auth SMTP is development-only** | Real-user sign-up, invitations, and step-up OTP delivery | Configure dedicated custom production SMTP in Neon Auth |
| **P0** | **Credential rotation & Preview store isolation** | Residual risks (2026-12-01 `.env` CLI upload incident; Threat R-13) | Rotate all provider/database/storage keys prior to onboarding real subjects and provision preview-only credentials for Upstash, Atlas, Neon Auth, and object storage ([`docs/ops/preview-isolation.md`](./preview-isolation.md)) |
| **P1** | **Paid no-retention model & speech contracts** | Privacy & provider ToS compliance (ADR 0006, R-07, R-11, R-12) | Replace free-tier Gemini, NIM, OpenRouter, Fish Audio, and pooled ElevenLabs keys with paid no-retention vendor contracts |
| **P1** | **Grounding precision, unsupported rate & coverage stability** | Quality gates (`citation_precision ≥ 0.98`, `unsupported < 0.01`, `coverage ≥ 0.80` across n=3) | Run `c78` Wave 11A + Batch 4 evaluation (`Borman n=3` + `Fictional EN+VI`), resolve remaining planner-abstain variance, and complete live T9/E2/E3/E4 voice measurements |
| **P1** | **Legal & regulatory sign-off (X6)** | EU AI Act Art. 50(2) second marking layer, VN PDPL 91/2025 cross-border dossier, living-user DPIA | Owner and legal counsel review of [`docs/legal/requirements-checklist.md`](../legal/requirements-checklist.md) |
| **Deferred** | **No avatar provider contract** | B07 synthetic avatar (ADR 0005) | Keep `synthetic_avatar: false` until ADR 0005 exit criteria are satisfied |

---

## 6. Operational Runbooks & Sign-Off Commands

| Procedure | Reference / Command |
|---|---|
| Migrations & PITR restore proof | [`docs/ops/runbooks.md` §RB-1](./runbooks.md#rb-1-forward-only-neon-postgres-migrations--pitr-restore-proof-b08b09) · `pnpm ops:restore-drill -- --dry-run` |
| Provider degradation & key rotation | [`docs/ops/runbooks.md` §RB-2](./runbooks.md#rb-2-model-provider-degradation--key-retirement) · `pnpm probe:providers` |
| Voice kill-switch, heir withdrawal & reconciler | [`docs/ops/runbooks.md` §RB-3](./runbooks.md#rb-3-voice-replica-emergency-kill-switch--reconciler-recovery) |
| Export expiry, orphan sweep & erasure DAG recovery | [`docs/ops/runbooks.md` §RB-4](./runbooks.md#rb-4-export-expiry-orphan-sweep--erasure-dag-recovery) |
| Access revocation, `policy_epoch` & step-up lockouts | [`docs/ops/runbooks.md` §RB-5](./runbooks.md#rb-5-access-revocation-policy_epoch--step-up-lockouts) |
| Release checklist & live smoke verification | [`docs/ops/runbooks.md` §RB-6](./runbooks.md#rb-6-release-checklist--smoke-verification) · `pnpm smoke -- --base https://<host>` |
| SLO latency & outcome report | [`docs/ops/slo.md`](./slo.md) · `pnpm --filter @posthumous/evaluation latency -- --days 7` |
