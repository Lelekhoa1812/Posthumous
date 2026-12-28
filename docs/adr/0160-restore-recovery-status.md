# ADR 0160: Name restore recovery on the status line

Status: accepted (2026-12-29)

## Context

A restore lookup stayed in thinking with Stop disabled. The status line still said thinking or answering, so the wait looked like an ordinary unfinished question.

## Decision

While a restore lookup is in flight, the status line says the previous answer is being recovered, unless a more specific note is already showing.

## Consequences

- The listener can tell the room is recovering a dropped answer, and why Stop waits.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
