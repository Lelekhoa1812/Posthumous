# Service levels for the conversation pipeline

Mission v5 item X4. First proposal, for owner review. Every number here comes from stored codes and timings only: no
question, answer, subject or account leaves the database (AGENTS.md invariant 7).

## How to measure

```bash
pnpm --filter @posthumous/evaluation latency -- --days 7 --out reports/ops-latency.md
```

Run it with `.env` loaded. It reads `turns.stage_timings`, `turns.state`, `turns.response_class` and `turns.error_code` over the owner connection (operator script) and prints per-stage p50/p95, outcome counts by state and error code, and the checks below. The checks report; nothing pages anyone yet.

## Objectives

| Objective | Target | Why |
| --- | --- | --- |
| Failure rate (FAILED or OUTCOME_UNKNOWN among finished turns) | ≤ 1 % | A grieving user who asks and gets nothing is the worst outcome after a wrong answer |
| Outcome unknown rate | ≤ 0.1 % | A step that may have run and was not repeated; each one needs a look |
| Server time across recorded stages, p95 | ≤ 8 s | The turn route budget is 60 s; voice-to-voice targets (1.5 s / 2.5 s, `docs/quality/human-likeness-protocol.md`) need the server well under this, so this is a ceiling, not the goal |
| Abstain rate | report; alert on a week-on-week change over 15 points | Abstaining is correct when the records are silent, so a level is not a fault; a sudden change is |
| Speech end to first audio (client-side, see below) | p50 ≤ 1.2 s, p95 ≤ 2.0 s; measurement target | Two-human pacing: a reply that starts after about 2 s feels like a stall |

Client-side voice timings (speech end to first audio) come from `window.__talkLatency` (T9) and are not stored server-side.

### First-audio budget (client-side measurement target)

Adopted by the owner on 2026-12-07 as a measurement target, not yet a release gate. Speech end to first audio, measured in the browser from `window.__talkLatency`, is checked by `firstAudioBudget` in `apps/web/src/lib/talk/conversation-metrics.ts` (unit-tested):

- p50 ≤ 1.2 s (`FIRST_AUDIO_P50_BUDGET_MS`)
- p95 ≤ 2.0 s (`FIRST_AUDIO_P95_BUDGET_MS`)

Each run reports `pass`, `fail` or `no_data` for each percentile. No production traffic exists yet (finding 2 below), so the check runs against the browser E2E and any owner-approved test run. Turn end reasons (`silence`, `incomplete_window`, `backchannel`, `model`, `max_length`) are recorded so the share of each can be reviewed against this budget.

**Release gate decision (open).** The budget is a measurement target only until the owner records it as a release gate. Because framework self-reports undercount the wait a listener experiences, the gate should be measured with the external timing harness in `scripts/ui/talk-ttfa-harness.mjs` on recorded audio cassettes, not only from `window.__talkLatency`. Frameworks report only their own internal clocks; the harness timestamps from the user's last voiced frame to the first audible sample of the memorial's voice, outside the product code (see `docs/quality/human-likeness-protocol.md` and `reports/Natural voice conversation agents.md`).

## First reading: test branch, 30 days to 2026-12-03

Not production. Turns written by eval runs and integration tests from a laptop.

- 4,687 turns started: 2,725 committed, 803 cancelled, 152 failed (`stale_epoch`, which tests cause on purpose), 77 outcome unknown, **930 still PROCESSING**.
- Server p95 29.4 s, dominated by step-ledger round trips from the laptop to the database (`docs/quality/server-latency-test-branch.md`).

## Findings to act on

1. **No sweep for abandoned turns** (fixed 2026-12-03 by migration 0036: the lease sweep closes turns still PROCESSING 20 minutes after they started as FAILED `abandoned`). 930 rows sit in PROCESSING. On the test branch they come from killed eval runs; in production a function that dies mid-turn would leave the same. A turn stuck in PROCESSING holds its session generation and is never reported. Needed: a scheduled sweep that moves PROCESSING turns older than the route budget (60 s plus margin) to FAILED with `error_code = 'abandoned'`, and counts them here.
2. **Production has no traffic to measure yet.** The report ran read-only against production on 2026-12-03 (owner approved): 0 turns in the last 30 days. Server latency in production needs a browser run of the talk room against the deployed app, or real use.
3. **Alerting** needs a channel the owner chooses (email, chat or a hosted monitor); until then this is a report.
