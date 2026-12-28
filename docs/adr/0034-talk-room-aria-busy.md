# ADR 0034: The talk room is marked busy while opening or answering

Status: accepted (2026-12-28)

## Context

The talk room already shows thinking and answering text. Assistive technology had no `aria-busy` signal that the room was still working, so a listener could treat a half-finished reply as complete.

## Decision

The room section sets `aria-busy` while the phase is `opening` or `thinking`. Listening and ready stay not busy.

## Consequences

- Stop, answering copy, and elapsed thinking seconds are unchanged.
- Production is not deployed while the live site returns HTTP 402.
- This is a talk-room change. It does not alter the answer pipeline.
