# ADR 0057: Speed budgets ignore machine load

Status: accepted (2026-12-28)

## Context

Two unit tests used tight wall-clock budgets. The safety-audit classify loop used 500 ms; under two eval processes it took 640 to 990 ms even though classify was not exponential. The original defect was about 9 seconds for ten overlapping kin-word strings. The router abort-during-wait test used 150 ms; under the same load it took 152 to 159 ms even though abort was scheduled at 20 ms and the cool wait was 2 seconds.

## Decision

The classify test still requires the same inputs and the same 500 ms budget, measured as process CPU time (`user + system`). The router abort tests still require abort before the wait finishes, with a 500 ms wall-clock bound that remains far below the 2 s cool and 10 s rate waits.

## Consequences

- Local `pnpm test` can run while evals are in progress without a false fail on these budgets.
- The ReDoS guard and abort-during-wait contracts are unchanged in intent.
