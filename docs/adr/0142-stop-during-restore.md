# ADR 0142: Do not cancel a restore lookup with Stop

Status: accepted (2026-12-29)

## Context

After an accepted stream ended with no answer, the room stayed in thinking while it looked up a committed reply. Stop still cancelled that lookup, hid a stored answer, and marked the question stopped.

## Decision

Stop, Escape, and page hide do not cancel a restore lookup. The Stop control stays disabled until that lookup finishes.

## Consequences

- A committed answer can still appear after the stream drop.
- Stop remains available while the question itself is in flight.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
