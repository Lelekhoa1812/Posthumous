# ADR 0155: A possible interruption does not lower playback during restore

Status: accepted (2026-12-29)

## Context

Hands-free speech during a restore lookup no longer stops kept playback. A possible interruption still lowered that voice at once. The later barge-in was ignored, so the kept line could stay quiet while the lookup finished.

## Decision

While a restore lookup is in flight, a possible interruption does not lower playback.

## Consequences

- A kept spoken line stays at full volume until the lookup finishes or misses.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
