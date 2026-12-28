# ADR 0133: Stop a prefetch retrieve at the talk retrieve deadline

Status: accepted (2026-12-29)

## Context

A live turn wraps retrieval in `withDeadline` using the talk retrieve budget. Prefetch already passed that budget into retrieval so a two-part hop could use it (T182). The prefetch retrieve itself was not raced against that deadline, so a hung retrieve could hold the speculative request past the budget.

## Decision

Prefetch retrieval is raced against the same talk retrieve deadline as a live turn. If that deadline misses, prefetch stores nothing and the real question still retrieves on its own.

## Consequences

- A hung prefetch retrieve no longer waits past the talk retrieve budget.
- This does not change the answer pipeline. Production is not deployed while the live site returns HTTP 402.
