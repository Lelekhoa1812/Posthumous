# Handoff: Posthumous talk quality and platform gaps (PAUSED)

_Written: 2026-12-24. Focus for next session: general continuation._

**Start here:** the job is paused until the owner says CONTINUE. Everything approved so far is live (commit `4953a50`, migrations 0058 to 0060 on production). First action on resume: ask the owner which item in section 5 to take.

## 1. Goal & Scope
- Make the Listening room talk like a person while every fact stays cited, and close platform gaps.
- Loop: measure, fix, test, side-by-side eval, ship, record. Decisions go to the owner as multiple-choice questions.
- Owner rules: work on `main`; push and deploy when there is no regression against live; the agent is the only judge of quality; gold label changes need explicit approval; no paid voice calls without asking; tests never use Gemini to write or check answers.

## 2. Current State & Changes Made
- Shipped on 2026-12-24 (see `BUILD_STATE.md` rows T67 to T69, ADR 0016 and 0017): off-topic quote check, unaccented Vietnamese, erasure with ratings, withdrawn voice lock, Enter while composing, honest search failure, password reset, database time limits, hourly uptime workflow, keeper list, weekly question, visit memory.
- Last full Vietnamese run (side by side, same hour), new against previous live: unsupported claims 2 vs 7, citation precision 0.981 vs 0.944, correct refusals 82/82 vs 81/82, answered 106 vs 109 of 128, all safety gates passed.
- Git: `main`, pushed. Deploys are manual (below). Dev server and local Redis containers are stopped.
- Local helpers, all git-ignored, in `.goal-loop/tools/`: `runenv_qa_localredis.py` (dev server env, test branch), `ci_int.py` (integration tests), `migrate_test.py`, `migrate_prod.py`, `gates.py <run-dir>`, `nim_health.py`, `embed_health.py`, `screens.mjs` (headless sign-in), test account file.

## 3. Key Decisions & Rationale
- Answer first, then the person's own words; third-person narrator; ask back when a question is ambiguous (ADR 0016).
- The keeper sees only questions the listener was told about, never safety replies (ADR 0017, migration 0060).
- Coverage gate stays a Wilson lower bound of 0.80, even though it still fails.

## 4. Failed Attempts & Gotchas
- A reboot wipes the session scratch folder. Keep run copies and helpers under `.goal-loop/`.
- Run web unit tests with `pnpm -s test` in `apps/web`; plain `vitest run test/unit` there fails on `@/` imports.
- The Neon Auth client rejects a failed request by throwing, not by returning `error`.
- Single eval runs vary by about 103 to 112 answered on identical code. Compare two versions side by side only.
- GLM slowness moves planning to the backup model, which lowers coverage. Check the planner mix before blaming code.
- Pinning the planner to GLM was tried and reverted: results got worse.
- `/api/ready` fails now and then while the Redis provider's monthly quota is used up. Conversations work without it.
- Not verified: a conversation on the live site (no production sign-in), voice playback with the new screens, a native speaker's read of the Vietnamese wording.

## 5. Next Steps
1. **Backup planner: tried qwen4, dropped (2026-12-24, owner decision).** Same-hour side by side (`.goal-loop/v21/pair47/`): unsupported 4 vs 2 live, citation precision 0.976 vs 0.987, coverage level (102 of 125, leaving out 3 items the live run failed to load). Do not retry without a new candidate model. Seen once in that run, not yet reproduced:
   - qwen4 branch: `pnd-14` (retirement date, typed without accents) answered with the wedding date.
   - live code: `pnd-14` got the crisis (Lifeline) message. **Fixed and shipped 2026-12-24 (672440c, `dpl_Gghr1WYKqyJwZAD2Ciy2o5FVR2Ha`):** the triage fallback nemotron-lightning caused it (5 of 30) and missed 6 of 30 distress messages; `turn_triage` now has its own role without it (`.goal-loop/tools/triage_bench.ts`, side by side `.goal-loop/v21/pair48/`: no difference attributable to the change).
   - Open: `claim_verification`, `social_reply` and `gap_line` can still fall back to lightning (unmeasured there). `Me co bao gio tha thu cho bo khong?` (unaccented history question) reads as a present view on all four models.
   - both: `ut-21` (grandchild on the son's side?) answered instead of abstaining.
   - eval load: starting two runs together can time out test-branch statements; start the second after the first item of the first.
2. Raise coverage (AG-4-vi). Also: one follow-up is asked back when it should be answered (`mt-07-t2`), and one should be PARTIAL (`mt-10-t4`).
3. Cut reply time (about 20 s typical).
4. Smaller: the "ask about" chips can show in Vietnamese on the English screen; a clip being rendered at the moment of withdrawal can be cached (ADR 0017).
- Owner to do: replace the three refused Gemini keys; optionally check the NVIDIA keys that return 429.
- Feature not chosen yet: starting the answer before the question ends.
Definition of done for item 1: side-by-side full Vietnamese run shows no regression, then push and deploy.

Deploy: `git archive HEAD` into an empty folder, copy `.vercel/project.json` into it, `npx --no-install vercel deploy --cwd <folder> --archive=tgz --prod --skip-domain --yes`, wait for GitHub CI, then `vercel promote <url> --cwd <folder> --yes`. Apply new migrations to production before pushing code that needs them.

## 6. Relevant Files & Skills
- Inspect first: `BUILD_STATE.md`, `docs/adr/0016-conversational-answer-design.md`, `docs/adr/0017-listener-signals-visit-memory.md`, `packages/answer/src/turn.ts`, `packages/router/src/roles.ts`.
- Eval: `pnpm -s eval --suite fictional --set pressure --mode product --lang vi --out <dir>` (242 questions, about 80 minutes; set `EVAL_SKIP_JUDGE=1`).
- Earlier handoff (turn-taking, closed): `handoff-2026-12-09.md`. Its owner-only device tests are still open. Its note that a push deploys production is out of date.
- Skills: `liam-skills:continuous-refine-loop`, `liam-skills:qa-tester`.
