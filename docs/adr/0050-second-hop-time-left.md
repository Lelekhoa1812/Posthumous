# ADR 0050: A two-part question hops when the retrieve budget still has room

Status: accepted (2026-12-28)

## Context

A two-part question can retrieve a second time with names the first pack mentioned. The hop was skipped whenever the first retrieval took more than 500 ms, even though the turn's retrieve deadline is 1,500 ms. On a slower database that skipped the hop for questions that still had time for it, so the second fact was never searched.

## Decision

The hop runs when at least 400 ms of the 1,500 ms retrieve budget remains. `RETRIEVE_HOP_FIRST_MS` still overrides that cap, so the eval can keep its own slower-database setting. Citation, safety, fail-closed relevance, empty `states`, and `unverified_order` are unchanged.

## Consequences

- Live two-part questions can still hop after a first retrieval slower than 500 ms, as long as the hop can finish inside the retrieve deadline.
- Production is not deployed while the live site returns HTTP 402. A side-by-side VI run against live `433e387` is still required before deploy.
