# ADR 0072: The composer primary button stays mounted while Send becomes Stop

Status: accepted (2026-12-28)

## Context

While a question was waiting, the talk room unmounted Send and mounted Stop. That swap moved focus and could drop a keyboard user's place.

## Decision

One primary button stays mounted. While the room is thinking it is Stop; otherwise it is Send. The label, type, and action change with the phase. Escape still stops a waiting turn.

## Consequences

- Focus can stay on the primary composer control when a question starts or stops.
- Production is not deployed while the live site returns HTTP 402.
