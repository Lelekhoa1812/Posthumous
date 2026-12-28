# ADR 0163: Hands-free names restore recovery

Status: accepted (2026-12-29)

## Context

During restore, the hands-free indicator used the thinking sentence. The status line already said the previous answer was being recovered. The two lines disagreed.

## Decision

While a restore lookup is in flight, the hands-free indicator uses the same recovery sentence as the status line.

## Consequences

- Hands-free and the status line name the same wait.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
