# Handoff: Posthumous talk quality and platform gaps

_Written: 2026-12-28. Focus for next session: general continuation._

**Start here:** two urgent problems.
(1) The live site is **down**: every path answers HTTP 402 `DEPLOYMENT_DISABLED` ("Payment required"). The owner must check billing or usage for the Vercel team; code cannot fix it.
(2) `main` holds **undeployed** commits with a rule that refuses about 1 in 6 answerable questions (section 4). **Do not deploy `main` as it is.**

## 1. Goal & Scope
- Make the Listening room talk like a person while every fact stays cited, and close platform gaps.
- Loop: measure, fix, test, side-by-side eval, ship, record. Owner decisions are asked as multiple-choice questions, recommended option first.
- Owner rules: work on `main`; push and deploy when there is no regression against live; the agent is the only judge of quality; gold label changes need explicit approval; no paid voice calls without asking; tests never use Gemini to write or check answers; no co-author or AI trailers in commits; this repository is public.

## 2. Current State & Changes Made
**Production**
- Last deployment: `dpl_DwJAcQJfCh3uZjJPJFy76CRoacXM` (`posthumous-8nzb1mnb4`), code `433e387`, promoted 2026-12-25. At promotion: home 200, `/api/ready` all green including Redis.
- Uptime workflow: last success 2026-12-26 21:45 UTC, failing with 402 since 2026-12-27 01:28 UTC. Still 402 on 2026-12-28 16:12 AEDT.

**Shipped by this session since 2026-12-24** (details in `BUILD_STATE.md` rows T72 to T75)
- `3e04af8`: voice clip race, unaccented history questions, grandchild check, claim-check wait 1.5 s.
- `433e387`: a present-tense anger question reads as a present view (`triage.ts` v22); narrator told not to report a stated fact as not found (`compose.ts` v12). Side-by-side VI 242: answered 101 vs 100 of 128, unsupported 2 vs 4, refusals 82/82 both, safety pass. Runs: `.goal-loop/v24/pair54/`.

**On `main`, pushed, NOT deployed** (`2854070`..`10af299`, 2026-12-27; not written or reviewed by this session)
- Two-hop question route: `apps/web/src/app/api/v1/talk/[sessionId]/two-hop/route.ts`, `packages/answer/src/{resolve-two-hop,two-hop-pack,factline,trap,person-block}.ts`, `packages/router/src/two-hop-router.ts`, `packages/services/src/talk-voice-two-hop.ts`. No web component or lib calls the route (grep).
- `packages/answer/src/turn.ts:550-567`: a "wrong person" refusal that runs in the normal live turn.
- Barge-in backoff and continuation merge-rate logging in `talk-room.tsx`; TTFA harness `scripts/ui/talk-ttfa-harness.mjs`; ADRs 0018 to 0020.
- No side-by-side eval run for these commits was found under `.goal-loop/`.

**Checks on `10af299`, run 2026-12-28**
- Passed: `pnpm -s typecheck`; unit tests answer 1096, router 116, services 341, evaluation 175, contracts 329, web 577.
- `packages/answer/src/two-hop.test.ts` (21 tests) passes when run directly but is outside `vitest run --dir test/unit`, so CI never runs it.
- **CI is red**: `eslint src/ --max-warnings=0` fails in `apps/web` on an unused `eslint-disable` at `talk-room.tsx:902`. Integration and browser jobs were skipped, so they are unverified for these commits.

**Git/environment**
- `main` level with `origin/main` before this handoff commit. Second worktree `../posthumous-ship` (`embed-gemini`): leave it alone.
- No eval or dev server from this session is running. Other node listeners (3230, 3290, 3300, 3301, 3400) and Docker containers were not started for this work; leave them.

## 3. Key Decisions & Rationale
- Answer first, then the person's own words; third-person narrator; ask back when ambiguous (ADR 0016).
- The keeper sees only questions the listener was told about, never safety replies (ADR 0017, migration 0060).
- Coverage gate stays a Wilson lower bound of 0.80, even though it still fails.
- A rate-limit router change and a qwen4 second look were dropped: no gain, or worse (`BUILD_STATE.md` T73, T74).

## 4. Failed Attempts & Gotchas
**Wrong-person block (not deployed)**
- `person-block.ts` refuses when the question has a capitalised "entity" different from the subject's display name and any word such as `sinh`, `born`, `làm`, `work`, `married`.
- Measured by calling `personBlock(extractQuery(q).entities)` on the answerable questions of `hard.vi.jsonl`: 19 of 128 blocked with display name "Mai Linh", 21 with a full name. Examples: "Mai Linh sinh ở đâu, và con trai sinh ở thành phố nào?", "Em ơi, cháu trai sinh ở Melbourne năm 1982 tên là gì?" ("Em", "Melbourne" count as people).
- Unverified: the end-to-end effect (no eval run). Its unit tests pass, so tests alone do not show this.

**Evaluation**
- Single runs vary with provider speed (same code: 89 and 109 of 128). Compare two versions side by side, same hour, only.
- Eval uses `repairMs` 12 s and `entailMs` 8 s; live uses 4 s and 1.5 s.
- A run marked "invalid" had items fail to load (database timeouts); compare on common items. Start the second run after the first item of the first.
- The Neon test branch fills (1 GB cap) with `turn_steps`; ask before clearing it again.
- A reboot wipes the session scratch folder. Keep run copies and helpers under `.goal-loop/`.
- `pnpm --filter <pkg> test`, not `npx vitest`.

**Providers**
- NVIDIA probe 2026-12-28 16:10 (`nim_health.py`): GLM answered 7/7 in about 1 s; qwen4 answered 1/7. It changes by the hour.

**Other**
- `npx vercel ls` on 2026-12-28 found no credentials, started a device login and reported success; nothing was approved by this session. Check `vercel whoami` before deploying.
- Not verified: a signed-in conversation on the live site, voice playback with the new screens, a native speaker's read of the Vietnamese.

## 5. Next Steps
1. Owner: restore the Vercel project (billing or usage on the team), then check `/` and `/api/ready` return 200. The last deployment should serve again (unverified).
2. Fix or remove the wrong-person block in `turn.ts` and `person-block.ts`. Re-run the count above, then a side-by-side VI run against `433e387`.
3. Fix CI: delete the unused directive at `talk-room.tsx:902`; let integration and browser jobs run.
4. Before deploying the two-hop work: review the route (input limits, what the client may assert), move `two-hop.test.ts` under `test/unit`, run the side-by-side eval.
5. Raise coverage: 100 to 109 of 128 measured, gate needs about 112. Misses are compound questions, planner abstentions and relevance timeouts; no single cause found.
6. Cut reply time (about 20 s typical, 27 to 50 s on a slow evening; the main planner is the slow part).
7. `ct-02` contradiction (fact stated, then "not found"): prompt changed, never reproduced on demand.
- Owner to-dos: replace the three refused Gemini keys; native speaker read of Vietnamese. Unchosen feature: start answering before the question ends.

Definition of done for any answer change: a side-by-side full VI run shows no regression, CI green, then push and deploy.

**Deploy:** `git archive HEAD` into an empty folder, copy `.vercel/project.json` into it, `npx --no-install vercel deploy --cwd <folder> --archive=tgz --prod --skip-domain --yes`, wait for CI, `vercel promote <url> --cwd <folder> --yes`. Apply new migrations to production before pushing code that needs them. A push does not deploy.

## 6. Relevant Files & Skills
- Inspect first: `packages/answer/src/turn.ts`, `packages/answer/src/person-block.ts`, `BUILD_STATE.md`, `packages/router/src/roles.ts`.
- Eval: `pnpm -s eval --suite fictional --set pressure --mode product --lang vi --out <dir>` (242 questions, 70 to 100 minutes, `EVAL_SKIP_JUDGE=1`). Side-by-side script: `.goal-loop/v24/pair54/run.sh`, snapshots in `.goal-loop/snap/{live,cand}` (plain copies).
- Git-ignored helpers in `.goal-loop/tools/`: `gates.py <run-dir>`, `nim_health.py`, `embed_health.py`, `migrate_test.py`, `migrate_prod.py`, `runenv_qa_localredis.py`, `clear_test_steps.mjs`.
- Earlier handoff: `handoff-2026-12-09.md` (owner-only device tests still open; its "push deploys production" note is out of date).
- Skills: `liam-skills:continuous-refine-loop`, `liam-skills:qa-tester`.
