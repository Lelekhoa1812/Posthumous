# Server stage latency (last 30 days)

Committed turns: 2698 (ABSTAIN 1271, ANSWER 729, BLOCK 423, NEUTRAL 142, ORIGINAL_PLAYBACK 13, PARTIAL 120). Milliseconds. Total is the sum of recorded stages, taking the longer of query and embed because they run together; time outside the stages (network, SSE, queueing) is not included.

| Stage | n | p50 | p95 | max |
| --- | --- | --- | --- | --- |
| authorize | 1832 | 2486 | 3288 | 15242 |
| safety | 2540 | 3980 | 4791 | 10349 |
| query | 1974 | 3161 | 5107 | 14624 |
| embed | 1974 | 4541 | 7082 | 14019 |
| retrieve | 1974 | 4758 | 6897 | 35204 |
| plan | 1832 | 3902 | 8340 | 29901 |
| verify | 466 | 585 | 3678 | 6299 |
| entail | 89 | 3299 | 3827 | 6981 |
| style | 1766 | 2486 | 3169 | 21409 |
| total | 2540 | 21572 | 29371 | 95416 |

## Reading these numbers (2026-12-03)

- Source: the Neon **test** branch, turns written by eval runs from a developer laptop. Not production.
- Every stage runs inside `runStep` (packages/runtime/src/ledger.ts): two transactions, each with role setup, a fence lock and a step row write. From the laptop each transaction pays several long round trips to Neon, so even `safety` (a local classifier, no model call) shows about 4 s. The stage numbers here are mostly database distance, not model time.
- `authorize` is the style-profile step's key (turn.ts step 4), not access control.
- Production numbers need the same report run against the production branch (read-only, numbers only): `pnpm --filter @posthumous/evaluation latency -- --days 7`. That run waits on the owner's go-ahead.
