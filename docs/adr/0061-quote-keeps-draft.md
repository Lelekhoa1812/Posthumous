# ADR 0061: Quote reply keeps a follow-up already in the composer

Status: accepted (2026-12-28)

## Context

Quote reply always replaced the composer. A follow-up the listener had already typed disappeared with no warning.

## Decision

If the composer already holds words, Quote reply leaves that draft in place and says to clear it first. An empty composer still receives the quote. Crisis wording is still never quoted.

## Consequences

- A typed follow-up is not lost when the listener quotes an earlier reply.
- This is talk-room honesty work and does not need a side-by-side VI eval. Production is not deployed while the live site returns HTTP 402.
