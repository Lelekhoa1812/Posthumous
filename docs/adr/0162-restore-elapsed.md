# ADR 0162: Keep elapsed seconds visible during restore recovery

Status: accepted (2026-12-29)

## Context

Elapsed seconds stayed visible while the room was thinking or answering. After the status line named restore recovery, those seconds disappeared, so the wait looked frozen.

## Decision

Elapsed seconds stay visible while the status line says the previous answer is being recovered.

## Consequences

- A restore lookup still shows how long the listener has been waiting.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
