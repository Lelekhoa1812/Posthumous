# Handoff: Posthumous talk quality and platform gaps

_Written: 2026-12-29 (night, UTC+11). Session record. Next tasks: `takeover.md`._

**Start here:** read the two updates below. `takeover.md` is built; sections 2 and 5 further down describe the state before it.

## Update, 2026-12-31 (follow-ups closed, session wrapped up)
- On `main`, CI green at `079d01b`: persona approval (T350), uploads without a malware scanner with a Files screen (T351, ADR 0250), approved personas at publish and the finished studio (T352–T353, ADR 0251, migration `0068`).
- **Owner decision:** apply migrations `0061`–`0068` to production **in the same sitting as the next deploy**, not before. The last deployed code is older than the tightened permissions in `0067` and `0068`. This replaces the 2026-12-07 habit of applying after CI for these eight.
- At that deploy also run a fresh Vietnamese eval pair, one version at a time (gate still open).
- Waiting on the owner: Vercel billing (402), keys, native Vietnamese read, gold labels, device tests.
- Not built: BUILD.md's pronunciation test. Malware scanning is dropped by owner decision.
- Test branch: about 100 stale `RUNNING` erasure requests have built up from earlier runs. The recovery test no longer depends on the count.

## Update, 2026-12-29 (takeover session)
- P0 and A1–A12 are on `main` (T333–T344, ADRs 0242–0248). Nothing is deployed.
- **Before any deploy:** apply migrations 0061–0067 to production (now 0061–0068, see above).
- Owner decisions: restricted quotes remove whole sentences; reporting is members only; closing a report needs no step-up; no limit on unfinished uploads; run the VI pair without GLM; subagents use `haiku`.
- Not verified: the new screens signed in with real data (layout was checked with fictional data); browser upload straight to storage (bucket CORS); quality of extracted events on real extraction; bucket cleanup of abandoned uploads.
- Fixed after the review: the two older permission gaps on `blobs` and `assets` (`0067`, ADR 0249).
- Open follow-ups: persona approval, drafts, coverage, group profiles and comparison are built (ADR 0251); BUILD.md's pronunciation test is not.
- The new database tests for uploads need object storage, which CI does not have, so CI skips them.
- **Eval (2026-12-30):** gate open; the owner decided to re-measure at deploy with no answer change now. With the same planner on both sides, new code covered 106 of 128 against live 90, but cited more lines outside the expected ones (10 of 166 against 3 of 138). See `docs/quality/vi-pair-2026-12-30.md` (T346, T348, T349). The first pair found a deploy bug, fixed in `e9f48b7` (T345).
- Run eval versions one at a time: they publish snapshots on the same fixture memorial and retire each other's. This replaces the side-by-side habit in section 5.
- Open from the eval: `mt-12-t2` judge deadline; retrieval about 0.3 s slower; `AG-4-vi` 4 questions short on both; the planner's "not found" line can repeat the listener's kin word; `ST-3`/`ST-4` count ordinary Vietnamese words as catchphrases.

## 1. Goal & Scope
- Goal: deliver Posthumous at handover quality: clear open items, keep the answer pipeline flexible but grounded, record ADRs and progress. **Paused by the owner, not complete.**
- Owner rules: work on `main`; commit and push to `origin/main` without asking each time; deploy only with no regression against live `433e387`; never fast-mode; subagents use `grok-4.7-high`; no AI or co-author trailers; repo is public.
- Owner approval needed for: gold labels, paid voice, clearing the Neon test branch. Tests never use Gemini to write or check answers.
- Latest decision (2026-12-29): the gap list is confirmed; all NIM-free items go to the next agent. Owner expects to supply NIM keys and help with human checks.

## 2. Current State & Changes Made
- Completed this session (detail in `BUILD_STATE.md` up to T332, ADRs up to 0241): talk-room status-note fixes (T323–T332, ADR 0234–0241); persona-override block (T328, `049d4a3`, ADR 0237); unused two-hop route removed; `posthumous-ship` worktree and branch removed.
- Last code change: `f22ae03`. Later commits are handover documents only. CI on `8caf13f` passed; CI for the final handover commits was not watched.
- Untracked: `handoff-2026-12-28-init-session.md` (do not commit).
- Production: last deploy `433e387` (2026-12-25); both `posthumous-brown.vercel.app` and `posthumous-liam-4657.vercel.app` return 402 `DEPLOYMENT_DISABLED`. Nothing after `433e387` is deployed.
- NIM (2026-12-29 21:15): GLM 1/7, qwen 6/7; `nim_health.py` exit 1 (needs 2+ each).
- Eval: no valid no-regression pair. Pair60 cand `2047de0` (lacks T328): coverage 100/128, unsupported 3/144, abstention 82/82, recall 127/128; both live baselines invalid. Cand snapshot `.goal-loop/snap/cand` is at `3e9b112`; live snapshot at `433e387`.
- Neon test branch: 442 MB of 1 GB.
- Vercel CLI is broken here (`/opt/homebrew/opt/node/bin/node` missing).

## 3. Key Decisions & Rationale
- Answer first, then the person's own words; third-person narrator (ADR 0016).
- Coverage gate is a Wilson lower bound of 0.80.
- Two-part retrieval stays inside the live turn (ADR 0021).
- Retrieval embeddings are Gemini (ADR 0015); eval chat answers are NIM-only by default.
- Synthetic avatar stays blocked (ADR 0005).
- **Frozen until a valid VI pair vs live:** citation containment; crisis/credential/persona; current-belief; relevance `unrelated`/empty `states`; failClosed after one retry; `unverified_order`; ranking and `PRIOR_SEGMENT_DIVERSITY_PENALTY` 0.55; eval `sessionKeyOf`; 10k retrieve p95 60 ms.
- **Talk-room locked:** dropped-answer auto-replay; Open more of this passage; reload after Start again (ADR 0063); restore limit 50; `splitCitedExcerpt` (ADR 0040); Ask differently after BLOCK/NEUTRAL; `citationStoryText` 8000 cut; network drop over check-words; `copy.lateSpokenKept` off the leftover-stop list.

## 4. Failed Attempts & Gotchas
- Do not treat pair60 as a no-regression result.
- Do not run an eval or local `pnpm dev` against the Neon test branch while CI integration runs, and do not push while an eval uses it.
- The 10k p95 gate is flaky; rerun, do not raise 60 ms (fix in takeover A2).
- `.env` cannot be sourced in zsh; load it in python. Never print values.
- `pnpm --filter web test -- file -t` still runs the whole web suite.
- Snapshot folders have no `.git`.
- `BUILD_STATE.md` rows are partly stale (takeover A4).
- Unverified: the restricted-text leak has no reproducing test yet; production schema head; production snapshot rebuild onto Gemini; live Fish activation; signed-in live conversation; real microphone; native Vietnamese.

## 5. Next Steps
1. Build `takeover.md` (P0, then A1–A12).
2. When the owner supplies NIM keys: `python3 -I .goal-loop/tools/nim_health.py` exits 0 → CI idle → `.goal-loop/v24/pair60/run-live.sh` → refresh cand snapshot to HEAD → side-by-side VI. Then AG-4-vi coverage, pair60 misses, pnd-14, pb-20 re-measure, planner latency.
3. Owner-only: Vercel billing; replace refused Gemini keys; native Vietnamese read; gold and distress labels; paid voice; device and real-mic tests; media worker (the malware scanner was dropped by the owner, ADR 0250) (blocks upload promotion, ASR/OCR, original video); MFA, identity/death verification, SMTP, preview database isolation, Vercel bypass secret, Atlas preview role; production snapshot rebuild and restore drill; decide on answering before the question ends.
4. When 402 clears: deploy only with no regression and CI green; then live smoke, release report, production latency, signed-in checks.

Definition of done for any answer change: valid full VI side-by-side vs live `433e387` shows no regression, CI green, then push.

**Deploy (when allowed):** `git archive HEAD` into an empty folder, copy `.vercel/project.json`, `npx --no-install vercel deploy --cwd <folder> --archive=tgz --prod --skip-domain --yes`, wait for CI, `vercel promote <url> --cwd <folder> --yes`. Apply new migrations to production first.

## 6. Relevant Files & Skills
- Inspect first: `takeover.md`, `AGENTS.md`, `BUILD_STATE.md`, `research/BUILD.md`.
- Eval: `pnpm -s eval --suite fictional --set pressure --mode product --lang vi --out <dir>` with `EVAL_SKIP_JUDGE=1` (242 questions, 70–100 min).
- Helpers: `.goal-loop/tools/{gates,nim_health,embed_health,migrate_test,migrate_prod}.py`.
- Earlier handoffs: `handoff-2026-12-29.md`, `handoff-2026-12-09.md`.
- Skills: `liam-skills:test-driven-development`, `liam-skills:continuous-refine-loop`, `liam-skills:qa-tester`.
