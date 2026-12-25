# Handoff: Posthumous talk quality and platform gaps

_Written: 2026-12-24. Focus for next session: general continuation._

**Start here:** everything built so far is live (commit `3e04af8`, `dpl_FXxKj8bUrcyx2jpBFB4cKQpGsFSH`; roll back to `dpl_4Qv9DvvpuaeVaiGXL9pZajTM3yyY`). Nothing is running. First action: ask the owner which item in section 5 to take.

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

- 2026-12-24, `3e04af8` (row T72): voice clip race fixed; unaccented history questions answered; grandchild rule added to the checking prompt only for grandchild questions (as a standing rule it broke a grandmother question); claim-check wait 0.9 to 1.5 s (owner); `mt-10-t4` expects a full answer (owner). Runs: `.goal-loop/v23/pair51/`.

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
1. Raise coverage. Live code measured 109/128 on 2026-12-25 with providers healthy (Wilson lower bound 0.780, gate needs 0.80, about 3 more answers); the same code measured 89/128 in a slow hour, so compare side by side only. Missed: compound questions answered in part, planner abstentions, relevance rejections. Checked 2026-12-25 on 5 multi-part questions: no single cause (planner often keeps both lines; on the misses it abstained, timed out or kept one line), so no change was made. The good and slow runs both started with the same NVIDIA keys refused, so the 89 to 109 swing is not explained by the keys alone. Also seen: on `ct-02` the narrator answered fully, then added a not-found sentence that contradicts it (not fixed).
2. Failed plans: at times most NVIDIA keys refuse GLM as over their limit (2 of 6 answered on 2026-12-24), and the router stops after 3 keys. A change that stopped counting refused keys showed no gain in a side-by-side VI run (88 answered each on 237 common questions; 7 failed plans against 4 live), so it was dropped. Separately, a wrong "unrelated" verdict was seen once on `kin-06`. An earlier note here that the checking model often returns no verdict was wrong: "combined none" means there was nothing to check. On the evening of 2026-12-25 all 6 keys answered again; GLM still took 2 to 10 s on a trivial prompt.
3. Present anger ("Mẹ còn giận bố không?"): fixed and live 2026-12-25 (433e387, triage v22). The narrator prompt (v12) now says not to report "not found" about something it states; that contradiction (ct-02) was seen once and not reproduced, so the change is unproven.
4. Cut reply time (about 20 s typical).
5. Smaller: "ask about" chips show Vietnamese story titles on the English screen (looks by design).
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
