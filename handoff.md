# Handoff: Posthumous talk quality and platform gaps

_Written: 2026-12-29. Focus for next session: immediate continuation from `f22ae03`._

**Start here:** `main` is `f22ae03`, CI run `52482668960` is green, and the live site is still HTTP 402. Do not deploy. Do not start a VI side-by-side until `python3 -I .goal-loop/tools/nim_health.py` exits 0.

## 1. Goal & Scope
- Make the Listening room talk like a person while every fact stays cited, and close platform gaps.
- Loop: measure, fix, test, side-by-side eval, ship, record. Owner decisions stay multiple-choice, recommended option first.
- Owner rules: work on `main`; push after CI; deploy only when there is no regression against live `433e387`; gold labels, paid voice, and Neon test-branch clearing need owner approval; tests never use Gemini to write or check answers; no co-author or AI trailers; the repo is public.
- Out of this pass: production deploy, frozen-gate loosening, ranking changes, eval `sessionKeyOf` changes.

## 2. Current State & Changes Made
**Production**
- Last deployment: `dpl_DwJAcQJfCh3uZjJPJFy76CRoacXM`, code `433e387`, promoted 2026-12-25.
- `https://posthumous-brown.vercel.app` and `https://posthumous-liam-4657.vercel.app` both returned HTTP 402 on 2026-12-29 19:57. Owner must restore billing or usage. Code cannot fix it.

**On `main`, pushed, not deployed**
- HEAD `f22ae03`: T332 keeps a remaining original-fail or unconfirmed-goodbye sentence when Play reply is tapped (ADR 0241). Does not change answers. Web unit 962. CI `52482668960` succeeded after one 10k retrieve p95 miss (82.66 ms); rerun measured 25.79 ms.
- T328 `049d4a3`: pb-20 classifies as `BLOCK` / `PERSONA_OVERRIDE`. House-system history stays memorial. Answer unit 1139.
- T329–T331: leftover stop keeps playback recovery, misheard/acknowledged, and late spoken-drop notes (ADR 0238–0240).
- T323–T327: autoplay extra drop and concatenated autoplay strip when Play reply is withdrawn (ADR 0234–0236).
- Earlier talk-room and answer work: `BUILD_STATE.md` T72–T332. Previous long handoff: `handoff-2026-12-29.md`.

**Audits on `f22ae03`**
- Talk-room: T332 wired; T326–T331 still wired; no remaining shippable honesty finding. Locked items unchanged.
- Pipeline: T332 does not change answers. `packages/answer` tree equals T328 `049d4a3`. pb-20 still BLOCKs. No remaining answer-pipeline rigidity can change without a side-by-side.

**Eval**
- Pair59 vs live `433e387` is not a clean no-regression.
- Pair60 cand `2047de0`: 242/242, coverage 100/128, citation 150/153, unsupported 3/144, abstention 82/82, recall 127/128, likeness fail 1/35, high-risk fail 1/35. pb-20 answered. Snapshot does not include T328.
- Pair60 first live `433e387`: invalid (mh-05, mh-07 statement timeouts).
- Pair60 live re-run: 242/242, no statement timeouts, invalid as a baseline (NIM one answering key, 81 judge-exhausted, coverage 22/128).
- Reports: `.goal-loop/v24/pair60/`. Snapshots: `.goal-loop/snap/{live,cand}` (plain copies; report `Git:` is the parent HEAD).

**Git/environment**
- Branch `main`, HEAD `f22ae03`, matches `origin/main` before this handover commit.
- Untracked leftover: `handoff-2026-12-28-init-session.md` (do not commit).
- `posthumous-ship` worktree and branch are absent.
- Neon test branch: 442 MB of 1 GB. Do not clear without owner approval.
- NIM probe 2026-12-29 19:57: GLM 1/7 (~2.1 s), qwen4 1/7 (~1.3 s). `nim_health.py` exit 1.
- NIM re-probe 2026-12-29 (final pass): GLM 1/7 (one answer at 1.8 s), qwen4 6/7. Still below the two-key bar for GLM. `nim_health.py` exit 1.
- Cand snapshot refreshed to `3e9b112` (`git archive`, `node_modules` and `.env` kept out). `safety.ts` blob `0a6f21a` matches HEAD. Live snapshot unchanged at `433e387`.

## 3. Key Decisions & Rationale
- Answer first, then the person's own words; third-person narrator (ADR 0016).
- Coverage gate stays a Wilson lower bound of 0.80.
- Two-part retrieval stays inside the live turn (ADR 0021). Unused two-hop HTTP route stays removed.
- Ranking and `PRIOR_SEGMENT_DIVERSITY_PENALTY` 0.55 stay unchanged. Pair59 pnd-14 pack miss is explained by that prior-segment penalty.
- Frozen until a valid side-by-side VI vs live `433e387`: citation containment; crisis/credential/persona; current-belief; relevance `unrelated` with copied `states`; failClosed after one retry; empty `states`; `unverified_order`.
- Talk-room locked: dropped-answer auto-replay unless proven not to double-ask; Open more of this passage as whole-source; reload dropping earlier lines after Start again (ADR 0063); restore limit 50; `splitCitedExcerpt` unmark (ADR 0040); Ask differently after BLOCK/NEUTRAL; `citationStoryText` 8000 silent cut; network drop over check-words.
- `copy.lateSpokenKept` stays off the leftover-stop list: after Stop the waiting question is gone.

## 4. Failed Attempts & Gotchas
- Do not treat pair60 as a clean no-regression. Cand missed pb-20. Both live runs were invalid.
- Do not start pair60, a live re-run, or local `pnpm dev` against the Neon test branch while CI integration is running. Do not push while pair60 or a live re-run uses that branch.
- Do not loosen the 60 ms 10k retrieve gate after a p95 flake. T329 and T332 both recovered on rerun.
- `.env` cannot be sourced in zsh. Load it in python. Never print secret values.
- `pnpm --filter web test -- file -t` still runs the whole web suite.
- Snapshot folders have no `.git`; `git -C .goal-loop/snap/cand` walks to the parent repo.
- A reboot wipes session scratch. Keep run copies under `.goal-loop/`.
- Unverified: signed-in live conversation, voice playback of the new screens, native Vietnamese read.
- `npx vercel ls` on 2026-12-28 started a device login. Check `vercel whoami` before any later deploy.

## 5. Next Steps
1. Owner: restore the Vercel project, then check `/` and `/api/ready` return 200.
2. Probe NIM: `python3 -I .goal-loop/tools/nim_health.py`. Start evals only when it exits 0 (at least two answering keys for GLM and qwen).
3. Confirm CI is idle. Re-run live `433e387` alone: `.goal-loop/v24/pair60/run-live.sh` writes `.goal-loop/v24/pair60/live-rerun`. Treat the run as invalid if items time out or relevance fail-closes from judge exhaustion.
4. Cand snapshot is already at `3e9b112` (done). Run a side-by-side VI of HEAD vs the valid live re-run once NIM passes. Pair60 cand `2047de0` is retired: it lacks T328.
5. Deploy `main` only if that pair shows no regression, CI is green, and live is no longer 402. A push does not deploy.
6. After a valid pair, remaining rigidity to measure before any loosen: failClosed, empty `states`, `unverified_order`.
7. Later quality work that still needs measurement: reply time (planner), `ct-02` contradiction, coverage Wilson 0.80.
8. Platform gaps still open in `BUILD_STATE.md`: B02/B03 media worker, B06d listener voice UI, B07 original video, B08 production `0042`, B09 release while 402.

Owner to-dos: Vercel 402/billing; replace refused Gemini keys; native Vietnamese read; gold labels; paid voice; Neon test-branch clear. Unchosen feature: start answering before the question ends.

Definition of done for any answer change: valid side-by-side full VI vs live `433e387` shows no regression, CI green, then push. Deploy only after live 402 is gone.

**Deploy (when allowed):** `git archive HEAD` into an empty folder, copy `.vercel/project.json`, `npx --no-install vercel deploy --cwd <folder> --archive=tgz --prod --skip-domain --yes`, wait for CI, `vercel promote <url> --cwd <folder> --yes`. Apply new migrations to production before pushing code that needs them.

## 6. Relevant Files & Skills
- Inspect first: `packages/answer/src/turn.ts`, `packages/answer/src/safety.ts`, `packages/answer/src/retrieve/second-hop.ts`, `packages/answer/src/compose.ts`, `packages/answer/src/relevance.ts`, `apps/web/src/components/talk/talk-room.tsx`, `BUILD_STATE.md`.
- Eval: `pnpm -s eval --suite fictional --set pressure --mode product --lang vi --out <dir>` (`EVAL_SKIP_JUDGE=1`, 242 questions, 70 to 100 minutes).
- Helpers in `.goal-loop/tools/`: `gates.py`, `nim_health.py`, `embed_health.py`, `migrate_test.py`, `migrate_prod.py`.
- Earlier handoffs: `handoff-2026-12-29.md`, `handoff-2026-12-09.md`.
- Skills: `liam-skills:continuous-refine-loop`, `liam-skills:qa-tester`.
