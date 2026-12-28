# ADR 0124: A two-part hop uses the turn retrieve deadline

Status: accepted (2026-12-29)

## Context

A two-part question can retrieve a second time with names the first pack mentioned. The hop ran only when the first retrieval finished within 1,100 ms of the live 1,500 ms retrieve deadline. Pair58 eval retrieve allowance is 8,000 ms, and every measured pair58 retrieve took at least 1,814 ms, so the hop never ran on that eval. Live `433e387` eval retrieves were also all slower than 1,100 ms.

## Decision

The turn passes its retrieve deadline into retrieval. The hop uses that deadline: live turns still hop only when the first retrieval leaves 400 ms of 1,500 ms, and an eval with an 8,000 ms retrieve allowance can hop when the first retrieval leaves 400 ms of that allowance. `RETRIEVE_HOP_FIRST_MS` still overrides the cap. Citation, safety, fail-closed relevance, empty `states`, and `unverified_order` are unchanged.

## Consequences

- A slower eval database no longer skips every two-part hop.
- Live production hop timing stays on the 1,500 ms retrieve deadline.
- Production is not deployed while the live site returns HTTP 402. A side-by-side VI run against live `433e387` is still required before deploy.
