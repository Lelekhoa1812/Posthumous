# ADR 0152: Goodbye is not undone by a restore lookup

Status: accepted (2026-12-29)

## Context

Stop does not cancel a restore lookup. Goodbye still used that Stop path. When the lookup finished, the room could write the restored answer and set the phase back to ready, putting a listener who had ended the conversation back in the room.

## Decision

A restore lookup writes its result only while that turn is still current and the listener is still in the room. Goodbye, a closed room, or a later turn skips those writes.

## Consequences

- Ending the conversation stays ended if a restore lookup finishes later.
- A failed goodbye can still show a restore result, because the listener remains in the room.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
