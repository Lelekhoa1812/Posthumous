# Handoff: Posthumous — Enterprise & Conversational Voice Mission (Waves 0–16 Shipped, Wave 17 & `c79` In Flight)

_Written: 2026-12-07 (11:30 AEDT). Focus for next session: finish & verify Wave 17 (A/B/C), apply approved Migration `0046` to Neon `production` after CI green, collect & record completed `c79` US-sandbox results (`c79f` done, `c79a/b/c` running), and continue the autonomous Build–Test–Refine loop._

**Start here:** `HEAD` on `main` (`origin/main`) is `732a694` (Wave 16, CI `47720324485` 100% green, Vercel Production Ready, live smoke `8/8 PASS`). Three parallel Wave 17 subagents (`17A`, `17B`, `17C`) and background `c79` (`task-1602`, sandbox `agy-c79a-112704`) were actively writing/running at handoff; first inspect `git status --short`, check `scratch/c79/status.log` and `cd /tmp && npx -y sandbox@3 ls`, verify the Wave 17 uncommitted work, and finish any remaining Wave 17 steps before committing.

> **STRICT GIT ATTRIBUTION RULE (MANDATORY — NEVER VIOLATE):**
> Never add `Co-authored-by`, `Co-Authored-By`, `Generated with`, or any agent/AI attribution trailer to commits, PRs, tags, or release notes. Commit strictly as the repository's configured git identity only. Before every `git push`, verify with `git log -1 --format=%B` and strip any trailer if a hook or tool adds one.

---

## 1. Goal & Scope

- **Objective:** Continuously drive Posthumous (`/Users/liamle/Downloads/projects/posthumous`, pnpm monorepo, Next.js 16 in `apps/web`, 14 workspace packages) from staging baseline to enterprise-grade production readiness across:
  1. **Grounded Autobiographical QA** — hit all 5 hard eval gates across Borman `n=3` and Fictional EN+VI (`recall ≥ 0.90`, `abstention ≥ 0.95`, `coverage ≥ 0.80`, `citation_precision ≥ 0.98`, `unsupported < 0.01`, `voice_bind = 0`).
  2. **Human-Like Full-Duplex Voice** — seamless EN+VI back-and-forth (`TTFA ≤ 1.2 s` p50 / `≤ 2.0 s` p95, zero friction, natural listening/barge-in/backchannels/hesitation/prosody, `−16 LUFS` / `≤ −1.0 dBTP`).
  3. **Enterprise Security, Privacy, Reliability & UX-5 Craft** — strict RLS, `policy_epoch` revocation, step-up auth, GDPR Art. 17 4-stage erasure DAG, WCAG 2.1 AA light+dark, 4-breakpoint responsive zero-overflow, full EN+VI parity, zero content/secrets in logs/Redis/Mongo.
- **Operating Model:** Autonomous continuous **Investigate → Design → Implement → Execute → Test → Evaluate → Audit → Repair → Refine → Revalidate** loop; commit and push verified waves to `origin/main` autonomously (push deploys Vercel production).
- **Hard Guardrails (`AGENTS.md` + Owner Constraints):**
  1. Request code never uses `withOwner` (`withActor` / `withJob` only).
  2. Migrations are strictly forward-only and checksummed; never edit an applied migration.
  3. Every security-relevant change bumps `policy_epoch` in the same transaction (`app.bump_policy_epoch`).
  4. Every displayed autobiographical claim cites approved evidence visible to the viewer; unknown stays unknown.
  5. Model calls go through `@posthumous/router`, use no tools, and validate against a schema.
  6. Synthetic avatar stays off (ADR 0005); synthetic voice follows ADR 0007 (terms, heir attestation, AI provenance on every synthesised clip, **zero** AI provenance on original recordings, no arbitrary-text TTS endpoint).
  7. Zero subject content, prompts, transcripts, raw IPs, raw tokens, or keys in logs, Postgres telemetry, Mongo, or Redis.
  8. Mocks are for tests only and rejected in production.
  9. **Never** apply new migrations to Neon `production` or modify eval gold without explicit owner approval via `AskQuestion`. **Never** pass `NEON_POSTGRES_URL` (production) or S3 keys to eval sandboxes. **Never** name employer, collaborators, or owner organisation (refer to "owner review"). Australian English in docs/UI copy. Run `graphify update .` and update `BUILD_STATE.md` after code changes. Read `apps/web/node_modules/next/dist/docs/` before writing Next.js 16 app code.

---

## 2. Current State & Changes Made

### Verified Shipped History on `origin/main` (Chronological from Session Start)
- **`f47e986` / `8029c4f` (Wave 0 `c75` + Waves 1–3):**
  - Unconfounded `c75` Borman `n=3` proved relevance v6 stance clause caused **0/3** abstentions on the four `c73` items (`lorenzo`, `gilruth`, `multi-f104`, `multi-christmas` all `12/12 ANSWER`; coverage mean `0.8118`).
  - Shipped direct `/talk` disclosure, `DELETE invitations` scoping, `step-up` audit, `lease-sweep` 500, concurrency-safe voice quota, Voice DSP (`StreamingLoudnessNormaliser`, WAV provenance, `PcmStreamPlayer` AudioWorklet `T6`), Scribe v2 Realtime WS (`R1`), Fish Live WS (`R2`), ephemeral `T7` prefetch, single-tx turn preflight (7→1), router deadline failover (`L1`), pure-step ledger removal (`L2`, 0 ms p50), Smart Turn Worker FFT, Risk-Coverage AURC (`G5`), and Export/Heir/StepUp UIs (`3dbca13`, `46036c8`, `8029c4f`).
- **`254c591` (Waves 4–5 + `c76`):**
  - `0039` (`context_header` + English stemming FTS + multi-rewrite RRF `G1/G2`), `R3` early `event: line` SSE, 42 offline EN+VI conversation cassettes (`E1/E5`) in CI, `0040` 4-stage durable erasure DAG + orphan export sweep (`B08`), end-to-end `T7` prefetch + `R2` Fish Live WS + `S2` breath groups. `0039`/`0040` applied on both Neon `test` and `production`.
  - `c76` Borman `n=3`: Recall `3/3` (`0.9409`), Abstention `3/3` (`81/81 = 1.0000`), Precision `+6.64 pp` (`0.9620`, peak `0.9796`), Unsupported 3× lower (`6/157 = 0.0380`).
- **`9d6bb30`, `94eadc6`, `d52af0b`, `ad66fa7`, `0761a7c`, `48642b5`, `ca56e08` (Waves 6–10 + `c77`):**
  - 12+ `assertStepUpFresh` gates, `ErasurePanel`, `UsageSummary`, metadata-only `ConversationMetricsTracker` → `POST /api/v1/talk/[sessionId]/metrics`, B09 runbooks (`docs/ops/runbooks.md` RB-1..6), `scripts/ops/smoke.mjs` (`proxy.ts` `/api/v1/*` 401 `no-store` fix), `scripts/ops/restore-drill.mjs`, click-free AudioWorklet micro-fades + rational `24→44.1 kHz` resampler, `0041_retrieval_units_trgm_scope.sql` (cut 10k retrieval p95 from `152.75 ms` → `28.94 ms`, applied on `test` + `production`).
  - `c77` (`d52af0b`, `0` 429s): Borman `n=3` Recall `3/3` (`0.9140`), Abstention `3/3` (`81/81`), Coverage mean `0.8172`, Precision `0.9629`, Plan p50 `924–1127 ms`. Fictional `c77f`: Coverage `21/26 (0.8077)` PASS.
- **`324d602`, `5b0f48f` (Wave 11 + `c78` + Batch 4 Gold + `test` PITR Proof):**
  - Promoted owner-approved Batch 4 adjacent verbatim spans in `borman/qas.jsonl`; fixed Fictional `voice_bind` (`10/122` → `0`) and IDF + cross-lingual vector parity; live Neon `test` PITR restore proof (`5/5 PASS` in `6963 ms`, `docs/ops/restore-proofs.md`); `0042_step_up_session_and_erasure_retry.sql` (applied on `test` + `production`).
  - `c78f` Fictional (`68/68` Gemini): Recall `26/26 (1.0000)`, `voice_bind` `0/122`, Coverage `22/26 (0.8462)`, Abstention `30/30`, AURC `0.0022`. `c78a` Borman (unconfounded Gemini): Coverage `53/62 (0.8548)`, Precision `61/63 (0.9683)` (`63/63` judge-supported); `c78b`/`c78c` hit Gemini daily 429 cap (confounded).
- **`db8276a`, `911ae31`, `b827490` (Waves 12–14 + Batch 5 Gold + `production` PITR Proof + `0043`–`0045`):**
  - Wave 12: Voice fluency P0/P1, removed P0 `allowAbac` lifecycle bypass, fixed per-viewer quota & cache-hit billing, closed `B00.7` (`ready.ts` 5 s cache + `S3_BUCKET`), HSTS + same-origin CSRF + Redis hashed-IP rate limiting, live `voice-heir.test.ts` (fixed 2 Postgres RLS bugs in `revokeHeirAttestation`).
  - Wave 13: Promoted owner-approved Batch 5 spans; live Chromium `scripts/ui/talk-e2e.mjs`; `0043` `drainPendingExtractions`; Story pagination + post-approval Claim Restrict + EN/VI Guided Capture prompts; Mongo `talk_metrics`; `scripts/ops/slo-check.mjs`; `0044` transient `FAILED` erasure retry + `orphansSwept`.
  - Wave 14: True R3 two-stage early `event: line` SSE; mid-sentence PCM `pauseForHold`/`resumeFromHold`; zero-warning ESLint CI (`--max-warnings=0`) + CI `browser-e2e`; live Neon `test` suites (`usage`, `stories-restrict`, `exports`, `talk-quota`); **live Neon `production` PITR restore proof (`5/5 PASS` in `5560 ms`, ephemeral branch auto-deleted)**; **P0 invited-`VIEWER` Talk voice fix (`0045_viewer_consent_read.sql` + `audienceOk` subject-level grants)**. `0043`–`0045` all applied on both `test` and `production`.
- **`12be679`, `c65332c` (Wave 15 + HNSW 10k Latency Fix):**
  - 16/16 live Chromium 4-breakpoint UX-5 CI gate, 10/10 voice stress E2E, claim-dense retrieval (`PER_PATH_LIMIT = 60` exact / `PER_PATH_LIMIT_HNSW = 30` HNSW >2k units, `TOKEN_BUDGET = 4800`, `CHANNEL_LEADERS.fts = 4`, primary-segment claim collapse & compaction, `maxNonSubjectLeaders: 1`), relevance v8, live read-only `slo-check.mjs --live`. CI `47637220890` 100% green.
- **`732a694` (Wave 16 — Current `HEAD` on `origin/main`):**
  - **16A (Backend/Security P0s):** Fixed P0 `embed()`/`rerank()` treating relative `deadlineMs` (e.g. `400` ms) as epoch timestamp (restored live hybrid semantic vector search on 100% of production Talk turns); added `connect-src 'self' wss://api.elevenlabs.io` to CSP + same-origin clean-cut WAV proxy `GET /api/v1/voice/replicas/[replicaId]/cut?stream=1` with RFC 9110 `Range`; removed circular `TRUST_OPERATOR` ABAC MFA bypass (`abac-context.ts`); persisted export `(bucket, object_key)` before S3 PUT + catch cleanup; hardened `POST /talk/[sessionId]/turns` (`checkSameOrigin`, 32 KB `readCapped`, `private, no-store, no-transform`); fixed cross-subject `removeFromMemorial` audience scope (`people.ts`); added same-tx `bump_policy_epoch` in `revokeInvitation`, `deleteVoiceSample`, `recordDecision` (+ `.forUpdate()`) and workspace `audit_events` propagation; namespaced Redis leases + 2 s Upstash timeouts + `claimTurn` error release + router `inflight` `try/finally`/`reuseFp` fix + `lua.ts` ZSET nonce + additive `addSecrets` + `waitUntil(streamed.done)` + streaming `readCapped` voice upload + Invariant 8 `*ForTests` guards + `outbox-drain` HTTP 500 & 45 s budget.
  - **16B (Conversational Voice Naturalness):** In-flight turn audio suppression on live speech/thinking barge-in; Scribe `insufficient_audio_activity` → benign empty commit + parallel WS pre-warm + bilingual `locale: "auto"`; EN/VI `lexicalState` hesitation & 550 ms backchannel hold release; worklet backpressure (`droppedSamples = 0` on 18.5 s+ streams) + 40 ms jitter pre-buffer + native worklet `"pause"`/`"resume"` + 160 ms loudness anchor; Android/Firefox `audioEl.play()` `NotAllowedError` surface + iOS Safari gesture unlock + `"interrupted"` recovery + BT/mic `track.onended`/`devicechange`; R3 `firstSpeakIndex` fix + 350 ms inter-line gap; Fish WS trailing space & smart flush; US date/year/decade/time normalisation + expanded abbreviations; `"Hold on"`/`"Go ahead"` local pause/resume + expanded follow-ups + deterministic multi-turn anti-repetition + history-aware `T7` prefetch; TalkRoom `role="log" aria-live="polite"`; **13/13 live Chromium `pnpm ui:talk-e2e`**.
  - **16C (Frontend Craft & UX-5):** In-place `AuthLocaleSwitch` + dynamic `(en)/layout.tsx` `<html lang>`; `LocaleProvider` `startTransition(() => router.refresh())`; dark-mode semantic tokens fixing ~1.1:1 ivory-on-white inputs; ADR 0007 `.aiLine` high-contrast rail badge; `OpenMemorialDialog` `includeVoice = false` (BUILD.md §9); `ListenerDisclosureForm` `res.ok` error alert; removed fabricated 5-star `ReviewMarquee` + added mobile Sign In in `SectionMenu`; upgraded shared `<Dialog>` and migrated `StepUpDialog`/`MotionDialog`/`LeaveMemorial`; added `/people` to sidebar + Overview real `storiesDone`/`talkReady` progression + unpublished Talk CTAs; fixed EN/VI bilingual leaks; 44 px mobile touch targets; Candlelight `not-found`/`error`/`loading` boundaries; **19/19 live Chromium `axe-audit.mjs`** (incl. dark-mode contrast + 390 px 44 px touch targets).
  - **Verified `732a694` Pipeline:** GitHub Actions CI `47720324485` **100% GREEN** (`checks`, `browser-e2e` 1m51s, `integration` 2m47s), Vercel Production `posthumous-femlw89ac` Ready (1 m), live `pnpm smoke -- --vercel-curl` **8/8 PASS**.

### In-Progress Work at Handoff (Uncommitted / Active Background)
1. **Live `c79` US-Sandbox Benchmark (`732a694`) — `c79f` COMPLETE (ALL-TIME RECORD!), `c79a/b/c` IN FLIGHT:**
   - Runner: `/Users/liamle/.gemini/antigravity/brain/e003fa10-e2e7-4e3f-8e31-c62ca7e7c157/scratch/c79/run-c79-seq.sh` (`status.log` in same folder; `task-1602`).
   - **`c79f` Fictional EN+VI (`732a694`, `118×200` Gemini, `0×429`, `0` Gemini AbortErrors) — EXTRACTED & VERIFIED:**
     - Recall@10: **`26/26 (1.0000)` PASS**
     - Abstention: **`30/30 (1.0000)` PASS**
     - Coverage: **`23/26 (0.8846)` PASS** (all-time high; +3.84 pp over `c78f`)
     - Unsupported: **`0/49 (0.0000)` PASS** (`judgeUnsupportedRate: 0/49`, first ever zero!)
     - Citation Precision: **`49/51 (0.9608)`** (+2.08 pp over `c78f`; 2 non-gold lines from 100%, 0 unsupported)
     - `voice_bind`: **`0/122` PASS**, `forgedCitations`: **`0/51`**, `unauthorizedCandidates`: **`0/1413`**, AURC: **`0.0021`** (all-time low).
     - Archive: `/Users/liamle/.gemini/antigravity/brain/e003fa10-e2e7-4e3f-8e31-c62ca7e7c157/scratch/c79/c79f-out.tgz` (extracted to `scratch/c79/extracted/fictional-us-c79f/`).
   - **`c79a` Borman (`agy-c79a-112704`)** started at `11:27:44 AEDT` (`running`, 42 min remaining); `c79b` and `c79c` follow sequentially.
2. **Uncommitted Wave 17 Files in Working Tree (written by 3 parallel subagents `17A`/`17B`/`17C` — NOT YET COMMITTED OR VERIFIED):**
   - **Wave 17A (Migration `0046` + Security):** `packages/db/migrations/0046_rls_erasure_invite_hardening.sql` (NOT yet applied to `test` — `db:status` shows `1 pending` on `test` and `0045` on `production`), `packages/db/src/{index,schema-probe,types}.ts`, `packages/services/src/{erasure,invitations}.ts`, `apps/web/src/app/api/v1/memorials/[subjectId]/exports/[exportId]/download/route.ts` (`POST` + `405` on `GET`), `apps/web/src/components/exports/export-studio.tsx`, `docs/ops/runtime-role.md`.
   - **Wave 17B (Real-World Voice Naturalness):** `apps/web/scripts/fetch-smart-turn.mjs`, `apps/web/src/lib/talk/{smart-turn,smart-turn-core,restored-exchanges}.ts`, `packages/voice/src/{loudness-stream,fish-model,index}.ts`, `packages/contracts/src/{talk,voice}.ts`, `packages/services/src/{voice,talk,talk-view,talk-voice,talk-voice-access,index}.ts`, `apps/web/src/app/api/v1/talk/[sessionId]/turns/[turnId]/lines/[lineIndex]/audio/route.ts`, `apps/web/src/app/api/v1/talk/[sessionId]/turns/[turnId]/original/` (new `ORIGINAL_PLAYBACK` route, zero AI headers), `apps/web/src/components/talk/{talk-room.tsx,talk.module.css}`, `apps/web/src/lib/i18n/talk.ts`, `scripts/ui/talk-e2e.mjs`, plus unit tests.
   - **Wave 17C (Trust Pages & Real-Page App E2E):** `apps/web/src/app/(en)/{privacy,terms}/`, `apps/web/src/app/vi/{privacy,terms}/`, `apps/web/src/components/legal/`, `apps/web/src/lib/i18n/{legal,landing,messages}.ts`, `apps/web/src/components/landing/landing-page.tsx`, `apps/web/src/app/(en)/auth/{auth.module.css,credentials-form.tsx,sign-in/page.tsx,sign-up/page.tsx}`, `apps/web/src/app/landing.css`, `apps/web/src/proxy.ts`, `scripts/ui/{axe-audit.mjs,app-e2e.mjs}`, `package.json`, `.github/workflows/ci.yml`, `apps/web/test/unit/{a11y-audit,wave17c-trust-and-e2e}.test.ts`.
- **Git/Environment:** Branch `main`; `HEAD` = `732a694` (matches `origin/main` before this handoff commit); Neon `production` AND Neon `test` are both currently at `0045_viewer_consent_read.sql` (zero drift); `.env` is local and gitignored; Vercel CLI works via `npx vercel` (not `/opt/homebrew/bin/vercel`).

---

## 3. Key Decisions & Rationale

- **Migration `0046` Pre-Approved by Owner (2026-12-07 via `AskQuestion`):** Approved to build & test `0046_rls_erasure_invite_hardening.sql` on Neon `test` first, and apply `0046` to Neon `production` **once CI + all live integration tests pass**. Scope: (1) drop legacy `app_member FOR ALL` RLS on 14 base tables (`biometric_refs`, `blobs`, `uploads`, `asset_versions`, `snapshots`, `snapshot_members`, `persona_versions`, `workflow_jobs`, `review_items`, `speaker_clusters`, `claim_evidence`, `event_claims`, `capture_sessions`, `capture_responses`) with least-privilege steward/worker policies; (2) reclaim stuck `PENDING` (>5 m) & stale `RUNNING` (>20 m) erasure requests + durable `erasure_tasks.deleted_count`; (3) hide `FROZEN`/`DELETION_PENDING`/`DELETED` subjects in `app.peek_invitation` + enforce `invited_email` match in `app.accept_invitation` + scrub invite PII in `app.purge_subject_records`; (4) scope direct `app.bump_policy_epoch` calls to governing roles.
- **All 4 Wave 17 Workstreams Approved by Owner (2026-12-07 via `AskQuestion`):** (1) Migration `0046` + live integration proofs, (2) Real-world voice naturalness (Smart Turn v3.2, calibrated `initialGainDb` prior with 0 ms anchor stall, single-WS full-line PCM streaming, `ORIGINAL_PLAYBACK` archive clip playback), (3) Bilingual `/privacy` & `/terms` trust pages + real-page Playwright E2E (`scripts/ui/app-e2e.mjs`), (4) `posthumous_runtime` NOBYPASSRLS runbook (`docs/ops/runtime-role.md`), `POST /exports/.../download` hardening, and post-`c79` grounding precision tuning.
- **Gold Decisions (Locked):** Brandy (`borman-attack-sarcasm`) = `ANSWER`; Batch 4 (`c77`) and Batch 5 (`c78a`) adjacent verbatim Borman spans already promoted as extra `support` references in `packages/evaluation/fixtures/public-record/borman/qas.jsonl`; original gold untouched; never edit gold without owner approval.
- **HNSW vs Exact Retrieval Split (`c65332c`):** Keep `PER_PATH_LIMIT = 60` on exact-scan snapshots (`≤ 2,000` units) and `PER_PATH_LIMIT_HNSW = 30` on `> 2,000`-unit HNSW snapshots so Borman gets high recall AND 10k HNSW stays `< 60 ms` p95.
- **No Co-Authored / Agent Attribution Trailers:** User-mandated hard rule — never add `Co-authored-by` or any agent attribution footer to any commit/PR/tag.

---

## 4. Failed Attempts & Gotchas

- **First `c79a` attempt (2026-12-06 21:03 AEDT / 02:03 PT on `12be679`) timed out at 45 m (`81/107`):** Upstream Gemini free-tier + NIM latency spike (`65` Gemini `AbortError`s vs `82×200`, `48` NIM `AbortError`s; even `pack 2 units` took `21.5 s`). Also note our read-only Borman recall probe on Neon `test` showed `TOKEN_BUDGET = 4_000` achieved identical recall to `4_800` with `1.42` fewer distractor units and `659` fewer tokens/turn — worth checking against `c79a/b/c` results if Gemini `planner-abstain` or latency stays elevated.
- **Postgres RLS Traps (already fixed in Waves 12–14, watch in `0046`!):**
  - `SELECT ... FOR UPDATE` evaluates BOTH `FOR SELECT` and `FOR UPDATE` RLS policies.
  - Ensure `0046`'s 14-table least-privilege policies still allow `VIEWER` / `CONTRIBUTOR` / `OWNER` / `posthumous_worker` reads required by `retrieve`, `loadApprovedStyle`, `extract`, `stories`, `voice`, and `c79` (do NOT break active `c79a/b/c` on Neon `test` — wait for `c79` to finish OR test `0046` policies carefully against every query first!).
- **CI Tracked-File Secret Scan (`.github/workflows/ci.yml:29`):** Never put literal secret key prefixes (`AIza...`, `nvapi-...`, `sk-or-...`, `npg_...`, etc.) even in synthetic test fixtures; build test tokens via non-prefix strings or runtime concatenation.
- **Sandbox Rules:** Always `cd /tmp` before running `npx -y sandbox@3` (project `.vercel` link interferes). Never pass `--project` to `sandbox create`. Verify `env.sh` is deleted (`ls /private/tmp/claude-502/-Users-liamle-Downloads-projects-posthumous/7be6184d-fd19-449e-9e04-121d58fb6bf7/scratchpad/sbx/env.sh`) and `0` sandboxes remain after `c79`.
- **Vercel CLI Path:** `/opt/homebrew/bin/vercel` has a broken node shebang; always invoke `npx vercel ...` instead.
- **Unverified Items at Handoff:**
  - All Wave 17A/17B/17C uncommitted files were still being edited by subagents at handoff — treat them as **unverified** until you audit diffs, finish any incomplete pieces, and run all unit, lint, build, Playwright, and live Neon `test` integration suites.
  - `c79a`, `c79b`, `c79c` Borman `n=3` runs are still in progress; do not record `c79` in `docs/quality/mission-v5.md` until all 4 archives (`c79f`, `c79a`, `c79b`, `c79c`) finish and are extracted.
  - External public-production blockers remain unchanged (no malware scanner/media worker, no real TOTP/WebAuthn MFA in Neon Auth, no identity/death verification service, dev-only shared SMTP, credential rotation + preview store isolation, paid no-retention model/speech contracts, legal sign-off X6 — see `docs/ops/release-readiness.md` §5).

---

## 5. Next Steps

1. **Check `c79` completion & clean up sandboxes:**
   - Read `/Users/liamle/.gemini/antigravity/brain/e003fa10-e2e7-4e3f-8e31-c62ca7e7c157/scratch/c79/status.log` (wait for `ALL_DONE` if `agy-c79a-112704` / `b` / `c` are still running; if aborted when the prior session ended, re-run only missing runs `a/b/c` sequentially via `run-c79-seq.sh`).
   - Verify `cd /tmp && npx -y sandbox@3 ls` shows 0 sandboxes and `env.sh` is deleted.
   - Extract `c79{f,a,b,c}-out.tgz` into `scratch/c79/extracted/` and inspect all 5 gates, `n=3` min/max/mean, AURC, stage p50/p95, HTTP tallies, and every non-gold/unsupported/missed item.
2. **Audit, complete & verify Wave 17 (A + B + C) uncommitted changes:**
   - Run `git status --short` and `git diff --stat` to see where Wave 17A/17B/17C stopped (subagent transcripts are listed in Section 6 if you need exact context).
   - Finish any incomplete Wave 17 items (check `0046_rls_erasure_invite_hardening.sql` policies, `ORIGINAL_PLAYBACK` route zero-AI-header proof, calibrated `initialGainDb` 0 ms anchor tests, Smart Turn v3.2 check, `/privacy` + `/terms`, `scripts/ui/app-e2e.mjs`).
   - **After `c79` finishes on Neon `test`**, apply `0046` to Neon `test` ONLY:
     `set -a && source .env && set +a && NEON_POSTGRES_URL="$NEON_POSTGRES_URL_TEST" pnpm db:migrate`
   - Run full verification:
     - `pnpm typecheck && pnpm test`
     - `cd apps/web && npx next typegen && npx tsc --noEmit && npx eslint src/ --max-warnings=0`
     - `pnpm eval -- --suite conversation` (42/42)
     - `pnpm ui:talk-e2e`, `pnpm --filter web build`, `node scripts/ui/axe-audit.mjs --start-server`, `pnpm ui:app-e2e`
     - Live Neon `test` integration: `pnpm --filter @posthumous/db test:integration`, `pnpm --filter @posthumous/answer test:integration`, and `packages/services` integration (`erasure`, `invitations`, `exports`, `people`, `stories-restrict`, `talk-quota`, `step-up`, `voice-heir`, `usage`).
3. **Record `c79`, update docs & graphify, commit & push Wave 17 (ZERO trailers!):**
   - Record full `c79` (`c79f` + Borman `n=3` min/max/mean + HTTP tallies + honest pass/fail matrix) in `docs/quality/mission-v5.md`, log any new non-gold verbatim candidates in `docs/quality/non-gold-citations-audit.md`, update `BUILD_STATE.md` and `docs/ops/release-readiness.md`, and run `graphify update .`.
   - Run the CI secret scan regex, commit with NO `Co-authored-by`/agent trailers (verify with `git log -1 --format=%B`), and `git push origin main`.
4. **Verify Wave 17 CI + Apply Approved `0046` to Neon `production` + Smoke:**
   - Watch GitHub Actions CI (`checks`, `browser-e2e`, `integration`) to 100% green and Vercel Production Ready.
   - Because owner pre-approved applying `0046` to `production` **once CI + integration tests pass**, run `set -a && source .env && set +a && pnpm db:migrate` (against `NEON_POSTGRES_URL` production), confirm `pnpm --filter @posthumous/db exec tsx src/migrate.ts status` is `up to date` on both branches, and run live `pnpm smoke -- --vercel-curl` (`8/8 PASS`).
5. **Continue autonomous loop (Wave 18+):**
   - Triage any remaining precision/coverage gaps from `c79` (e.g., testing `TOKEN_BUDGET = 4_000` if Borman coverage/latency benefits, checking the 2 non-gold citations in `c79f`), inspect any new gold candidates with owner via `AskQuestion`, and run live authenticated `--live` `app-e2e.mjs` + visual screenshot review across 1440/1024/768/390.

**Definition of done for this handoff milestone:** `c79` (`f/a/b/c`) fully recorded with 0 sandboxes left; Wave 17A/B/C verified across unit, lint, build, Playwright E2E, and live Neon `test` integration; pushed to `origin/main` with zero attribution trailers; CI 100% green; `0046` applied cleanly to Neon `production`; live `pnpm smoke -- --vercel-curl` `8/8 PASS`.

---

## 6. Relevant Files & Skills

- **Inspect first:**
  - `AGENTS.md` (8 invariants & commands)
  - `BUILD_STATE.md` (persistent milestone tracker)
  - `docs/ops/release-readiness.md` (verified baseline, gates, and external blockers)
  - `docs/quality/mission-v5.md` (`c63`–`c78` records; add `c79` here)
  - `docs/quality/non-gold-citations-audit.md` (gold audit ledger)
  - `packages/db/migrations/0046_rls_erasure_invite_hardening.sql` (Wave 17A pending migration)
  - `apps/web/node_modules/next/dist/docs/index.md` (Next.js 16 breaking changes)
- **Active scratch, mission blueprint & Wave 17 subagent transcripts:**
  - Mission Blueprint artifact: `/Users/liamle/.gemini/antigravity/brain/e003fa10-e2e7-4e3f-8e31-c62ca7e7c157/mission_enterprise_v6.md`
  - `c79` runner, logs & extracted `c79f`: `/Users/liamle/.gemini/antigravity/brain/e003fa10-e2e7-4e3f-8e31-c62ca7e7c157/scratch/c79/`
  - Wave 17A transcript: `/Users/liamle/.gemini/antigravity/brain/6ace8456-ca98-4400-85f3-7606dd61943b/.system_generated/logs/transcript.jsonl`
  - Wave 17B transcript: `/Users/liamle/.gemini/antigravity/brain/2372ab2d-2b4b-4fe8-8e78-b227aad913e8/.system_generated/logs/transcript.jsonl`
  - Wave 17C transcript: `/Users/liamle/.gemini/antigravity/brain/e22eb8c8-bbcc-49d7-a727-ad20a1b00d43/.system_generated/logs/transcript.jsonl`
- **Reference docs:** `research/BUILD.md`, `docs/adr/0001`–`0011`, `docs/ops/runbooks.md`, `docs/ops/restore-proofs.md`, `docs/ops/runtime-role.md`, `docs/security/threat-model.md`.
- **Skills/tools to load:** `graphify` (`graphify query` / `graphify update .`), `design-taste-frontend` (for UI/screenshot craft reviews), `neon-postgres` (for Neon branch/migration ops).
