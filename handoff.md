# Handoff: Posthumous talk quality and platform gaps

_Written: 2026-12-29 (evening, UTC+11). Focus for next session: resume the paused goal._

**Start here:** the goal is **paused by the owner**, not complete. Live is HTTP 402 and NIM fails the eval gate. Confirm with the owner which items in section 5 to build, then start there.

## 1. Goal & Scope
- Make the Listening room talk like a person while every fact stays cited, close platform gaps, keep ADRs and `BUILD_STATE.md` current.
- Owner rules: work on `main`; commit and push to `origin/main` without asking each time; deploy only with no regression against live `433e387`; never fast-mode; subagents use `grok-4.7-high`; no AI or co-author trailers; repo is public.
- Owner approval needed for: gold labels, paid voice, clearing the Neon test branch. Tests never use Gemini to write or check answers.

## 2. Current State & Changes Made
- Branch `main` = `origin/main`. Last code change `f22ae03` (T332, ADR 0241). Later commits are handover records. CI on `8caf13f` passed.
- Untracked: `handoff-2026-12-28-init-session.md` (do not commit).
- `posthumous-ship` worktree and branch are gone.
- Production: last deploy `433e387` (2026-12-25). Both `posthumous-brown.vercel.app` and `posthumous-liam-4657.vercel.app` return 402 `DEPLOYMENT_DISABLED`.
- Not deployed: everything on `main` after `433e387`, including T328 (persona-override block, `049d4a3`).
- NIM (2026-12-29 21:15): GLM 1/7 answering, qwen 6/7. `nim_health.py` exit 1 (needs 2+ each).
- Cand snapshot `.goal-loop/snap/cand` = `3e9b112` code. Live snapshot `.goal-loop/snap/live` = `433e387`.
- Neon test branch: 442 MB of 1 GB.
- Eval history: T1–T332 in `BUILD_STATE.md`. No valid no-regression pair exists. Pair60 cand `2047de0` (retired): coverage 100/128, unsupported 3/144, abstention 82/82, recall 127/128. Its live baseline runs were both invalid.
- Vercel CLI is broken on this machine (`/opt/homebrew/opt/node/bin/node` missing).

## 3. Key Decisions & Rationale
- Answer first, then the person's own words; third-person narrator (ADR 0016).
- Coverage gate is a Wilson lower bound of 0.80.
- Two-part retrieval stays inside the live turn (ADR 0021).
- Retrieval embeddings are Gemini (ADR 0015). Eval chat answers are NIM-only by default.
- Synthetic avatar stays blocked (ADR 0005).
- **Frozen until a valid VI pair vs live:** citation containment; crisis/credential/persona; current-belief; relevance `unrelated`/empty `states`; failClosed after one retry; `unverified_order`; ranking and `PRIOR_SEGMENT_DIVERSITY_PENALTY` 0.55; eval `sessionKeyOf`; 10k retrieve p95 60 ms.
- **Talk-room locked:** dropped-answer auto-replay; Open more of this passage; reload after Start again (ADR 0063); restore limit 50; `splitCitedExcerpt` (ADR 0040); Ask differently after BLOCK/NEUTRAL; `citationStoryText` 8000 cut; network drop over check-words; `copy.lateSpokenKept` off the leftover-stop list.

## 4. Failed Attempts & Gotchas
- Do not treat pair60 as a no-regression result.
- Do not run an eval or local `pnpm dev` against the Neon test branch while CI integration runs, and do not push while an eval uses it.
- The 10k retrieve p95 gate is flaky (9 samples, first dropped). Rerun; do not raise 60 ms.
- `.env` cannot be sourced in zsh. Load it in python. Never print values.
- `pnpm --filter web test -- file -t` still runs the whole web suite.
- Snapshot folders have no `.git`.
- `BUILD_STATE.md` rows are partly stale: B06d says PENDING but the studio and talk voice UI exist; X2 is largely built; the "apply `0042` to production" note is closed by later rows (files now run to `0060`).
- Unverified: production schema head, production snapshot rebuild onto Gemini vectors, live Fish activation, signed-in live conversation, real microphone, native Vietnamese.

## 5. Next Steps

### A. Buildable now, no NIM needed (verify with unit tests or saved reports)
| ID | Item | Start at | Size |
|---|---|---|---|
| A1 | Require a listen token when accepting the clean minute (`acceptVoiceCut` takes none; preview-end does) | `packages/services/src/voice.ts` | S |
| A2 | Harden 10k p95 sampling, keep 60 ms (needs CI's Neon run to confirm) | `packages/answer/test/integration/retrieve.test.ts` | S |
| A3 | Unit test for the rebuilt-cut hash refusal (C3.3) | `packages/services/test/unit/voice-fish-model.test.ts` | S |
| A4 | Refresh stale ledger and quality docs (B06d, X2, `0042`, region `sin1`, C-G53, DoD status, release report) | `BUILD_STATE.md` | S |
| A5 | Loudness for ElevenLabs MP3 output (only WAV is levelled) | `packages/services/src/voice.ts` | M |
| A6 | Classify pair60 cand coverage and unsupported misses from the saved trace (analysis only) | `.goal-loop/v24/pair60/cand/trace.jsonl` | M |
| A7 | Text-mode grounding suite (C-G36) | `packages/evaluation/src/eval/metrics.ts` | M |
| A8 | Resumable upload API and UI, quarantine only (B02; promotion needs a scanner) | `packages/contracts/src/api.ts` | L |
| A9 | Event graph writes: `events` tables exist, nothing writes them (B04) | `packages/memory/src/extract.ts` | M |
| A10 | Republish the unrestricted text of a restricted window (B04). May change retrieval | `packages/memory/src/review.ts` | M |
| A11 | Incident workflow and admin ops UI (B08) | `docs/ops/runbooks.md` | L |
| A12 | Remaining §9 text screens: persona studio, executor console (U1) | `apps/web/src/app/app/m/[subjectId]/` | L |

### B. Blocked on NIM (and Gemini embeddings)
- Valid live `433e387` re-run, then side-by-side VI of HEAD.
- AG-4-vi coverage, unsupported/citation, pnd-14 pack miss, other pair60 misses (t-05, t-10, kin-05, ct-01, xl-13, ut-13, mt-*), pb-20 re-measure, ST-3/4/7, voice_bind 15/242, planner latency.
- Any change to a frozen gate.

### C. Blocked on the owner or a person
- Restore Vercel billing. Replace refused Gemini keys. Supply answering NIM keys.
- Native Vietnamese read; gold and distress labels; paid voice (C-G2, live Fish probe); device and real-mic tests.
- Malware scanner and media worker (blocks B02 promotion, B03 ASR/OCR, B07 original video).
- MFA, death/executor verification, custom SMTP, preview database isolation, Vercel bypass secret, Atlas preview role.
- Production snapshot rebuild and point-in-time-restore drill on the current project.
- Feature choice: start answering before the question ends.

### D. Blocked on deploy (402)
- Live smoke, release report evidence, production latency from the Singapore region, live visual and signed-in checks.

**Resume order when unblocked:** `python3 -I .goal-loop/tools/nim_health.py` exits 0 → CI idle → `.goal-loop/v24/pair60/run-live.sh` → side-by-side VI of HEAD (refresh the cand snapshot first) → deploy only with no regression and no 402.

Definition of done for any answer change: valid full VI side-by-side vs live `433e387` shows no regression, CI green, then push.

**Deploy (when allowed):** `git archive HEAD` into an empty folder, copy `.vercel/project.json`, `npx --no-install vercel deploy --cwd <folder> --archive=tgz --prod --skip-domain --yes`, wait for CI, `vercel promote <url> --cwd <folder> --yes`. Apply new migrations to production before pushing code that needs them.

## 6. Relevant Files & Skills
- Inspect first: `BUILD_STATE.md`, `research/BUILD.md`, `packages/answer/src/{turn,safety,compose,relevance}.ts`, `apps/web/src/components/talk/talk-room.tsx`.
- Eval: `pnpm -s eval --suite fictional --set pressure --mode product --lang vi --out <dir>` with `EVAL_SKIP_JUDGE=1` (242 questions, 70–100 min).
- Helpers: `.goal-loop/tools/{gates,nim_health,embed_health,migrate_test,migrate_prod}.py`.
- Earlier handoffs: `handoff-2026-12-29.md`, `handoff-2026-12-09.md`.
- Skills: `liam-skills:continuous-refine-loop`, `liam-skills:test-driven-development`, `liam-skills:qa-tester`.
