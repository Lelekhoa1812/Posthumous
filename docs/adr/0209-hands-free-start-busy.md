# ADR 0209: The talk room is busy while hands-free opens the microphone

Status: accepted (2026-12-29)

## Context

Hands-free start named “Getting the microphone ready…” on the indicator, but the room was not marked busy during that wait. Original-clip opening and goodbye confirmation already marked the room busy.

## Decision

The talk room is `aria-busy` while hands-free is opening the microphone.

## Consequences

- Assistive technology can tell that the room is still opening hands-free.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
