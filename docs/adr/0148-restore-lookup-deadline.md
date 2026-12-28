# ADR 0148: Stop waiting for a hung restore lookup

Status: accepted (2026-12-29)

## Context

After an accepted stream drop, the room looked up a committed reply and disabled Stop until that lookup finished. A hung restore request could leave the listener in thinking with no way to stop.

## Decision

The restore lookup uses a 4 second deadline. If it times out, the drop stays unknown and Stop is available again.

## Consequences

- A hung lookup no longer traps the room in thinking.
- A completed lookup can still show a committed reply or name an ended conversation.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
