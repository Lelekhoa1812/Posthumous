# Handoff: Posthumous talk quality and platform gaps

_Written: 2026-12-24. Focus for next session: general continuation._

**Start here:** everything built so far is live (commit `9da0881`, `dpl_4Qv9DvvpuaeVaiGXL9pZajTM3yyY`; roll back to `dpl_BuXJLXmV3pRt8eqv5zhdSey4kf6k`). Nothing is running. First action: ask the owner which item in section 5 to take.

## 1. Goal & Scope
- Make the Listening room talk like a person while every fact stays cited, and close platform gaps.
- Loop: measure, fix, test, side-by-side eval, ship, record. Decisions go to the owner as multiple-choice questions.
- Owner rules: work on `main`; push and deploy when there is no regression against live; the agent is the only judge of quality; gold label changes need explicit approval; no paid voice calls without asking; tests never use Gemini to write or check answers.

## 2. Current State & Changes Made
- Shipped on 2026-12-24 (see `BUILD_STATE.md` rows T67 to T69, ADR 0016 and 0017): off-topic quote check, unaccented Vietnamese, erasure with ratings, withdrawn voice lock, Enter while composing, honest search failure, password reset, database time limits, hourly uptime workflow, keeper list, weekly question, visit memory.
- Also shipped 2026-12-24: weak backup models removed from the distress check (`672440c`) and the claim check (`bf8906e`); a history question read as both "view now" and "past" is now answered.
- Last full Vietnamese run (side by side, same hour), `bf8906e` against the previous live: answered 107 vs 102 of 128, unsupported 1 vs 2, citation precision 0.994 vs 0.987, correct refusals 81/82 vs 82/82, safety gates pass. The live run had load failures, so read the gap as "no regression", not as a gain. Runs: `.goal-loop/v22/pair49/`.
- Claim-check bench (NIM only, `.goal-loop/tools/verify_bench.ts`), wrong claims passed: GLM 0/29, nemotron-super 3/30, qwen4 3/30, nemotron-lightning 9/30, laguna 12/30.
- Git: `main`, pushed. Deploys are manual (below). Dev server and local Redis containers are stopped.
- Local helpers, all git-ignored, in `.goal-loop/tools/`: `runenv_qa_localredis.py` (dev server env, test branch), `ci_int.py` (integration tests), `migrate_test.py`, `migrate_prod.py`, `gates.py <run-dir>`, `nim_health.py`, `embed_health.py`, `screens.mjs` (headless sign-in), test account file.

- 2026-12-24, `9da0881`: the dangling-pronoun drop rule was removed. A second planning pass for half answers was tried and reverted (helped 1 of 6 probes, +5 to 10 s).

## 3. Key Decisions & Rationale
- Answer first, then the person's own words; third-person narrator; ask back when a question is ambiguous (ADR 0016).
- The keeper sees only questions the listener was told about, never safety replies (ADR 0017, migration 0060).
- Coverage gate stays a Wilson lower bound of 0.80, even though it still fails.

## 4. Failed Attempts & Gotchas
- A reboot wipes the session scratch folder. Keep run copies and helpers under `.goal-loop/`.
- Run web unit tests with `pnpm -s test` in `apps/web`; plain `vitest run test/unit` there fails on `@/` imports.
- The Neon Auth client rejects a failed request by throwing, not by returning `error`.
- Starting two eval runs together can time out test-branch statements: start the second after the first item of the first.
- Single eval runs vary by about 103 to 112 answered on identical code. Compare two versions side by side only.
- GLM slowness moves planning to the backup model, which lowers coverage. Check the planner mix before blaming code.
- Pinning the planner to GLM was tried and reverted: results got worse.
- `/api/ready` fails now and then while the Redis provider's monthly quota is used up. Conversations work without it.
- Not verified: a conversation on the live site (no production sign-in), voice playback with the new screens, a native speaker's read of the Vietnamese wording.

- The Neon test branch fills up (1 GB cap) with eval step results in `turn_steps`; CI integration then fails with "could not extend file". Cleared 2026-12-24 with `.goal-loop/tools/clear_test_steps.mjs` after owner approval (936 to 282 MB). Since then an eval run deletes its own step results when it finishes, and sweeps eval-workspace steps older than 24 h (`packages/evaluation/src/eval/purge-steps.ts`). A killed run leaves its rows until a later run's sweep. Other rows (turns, older embeddings) still grow, far more slowly.

## 5. Next Steps
Each prompt or routing change needs its own side-by-side full run (about 90 minutes).
1. Raise coverage (AG-4-vi: 97/128 in the last run with GLM unreliable, Wilson lower bound 0.677, needs 0.80). Also `mt-07-t2` is asked back when it should be answered, `mt-10-t4` should be PARTIAL.
2. `ut-21` ("does she have a grandchild on her son's side?") is answered with the son's birth line. Likely cause (inferred from the trace): the letter calls her baby "cháu", which the relevance judge reads as grandchild.
3. Some history questions typed without accents are still refused as a present view (for example "Me co bao gio tha thu cho bo khong?"). A triage prompt line was tried and reverted: it lost distress recall (9 of 36 missed).
4. Claim check deadline (`ENTAIL_MS = 900`, `packages/answer/src/turn.ts`): with Gemini out of quota the NIM fallback often misses it (super-vl p90 1213 ms). It fails safe (her quote is shown). Raising it costs reply time: owner decision.
5. Cut reply time (about 20 s typical).
6. Smaller: "ask about" chips show Vietnamese story titles on the English screen (looks by design: original titles); a voice clip rendering at the moment of withdrawal can be cached (ADR 0017).
- Owner to do: replace the three refused Gemini keys; optionally check the NVIDIA keys that return 429; a native speaker's read of the Vietnamese wording.
- Feature not chosen yet: starting the answer before the question ends.
- Dropped, do not retry without a new candidate: qwen4 as backup planner (`.goal-loop/v21/pair47/`).
Definition of done for any item: side-by-side full Vietnamese run shows no regression, then push and deploy.

Deploy: `git archive HEAD` into an empty folder, copy `.vercel/project.json` into it, `npx --no-install vercel deploy --cwd <folder> --archive=tgz --prod --skip-domain --yes`, wait for GitHub CI, then `vercel promote <url> --cwd <folder> --yes`. Apply new migrations to production before pushing code that needs them.

## 6. Relevant Files & Skills
- Inspect first: `BUILD_STATE.md`, `docs/adr/0016-conversational-answer-design.md`, `docs/adr/0017-listener-signals-visit-memory.md`, `packages/answer/src/turn.ts`, `packages/router/src/roles.ts`.
- Eval: `pnpm -s eval --suite fictional --set pressure --mode product --lang vi --out <dir>` (242 questions, about 80 minutes; set `EVAL_SKIP_JUDGE=1`).
- Earlier handoff (turn-taking, closed): `handoff-2026-12-09.md`. Its owner-only device tests are still open. Its note that a push deploys production is out of date.
- Skills: `liam-skills:continuous-refine-loop`, `liam-skills:qa-tester`.
