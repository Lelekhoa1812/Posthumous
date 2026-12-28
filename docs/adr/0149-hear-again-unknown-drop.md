# ADR 0149: Hear again after an unknown or network drop

Status: accepted (2026-12-29)

## Context

Copy, Quote, and Save already stayed open when an unknown or network drop had verified lines. Hear again still required an answered exchange, so a voice-on listener could not play those lines.

## Decision

Hear again stays available when the exchange is answered, or failed with `turn_unknown` or `network`, and already has a turn id and spoken lines. Crisis wording stays closed.

## Consequences

- A voice-on listener can play verified lines that arrived before the drop.
- Reload restore of earlier lines stays without Hear again.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
