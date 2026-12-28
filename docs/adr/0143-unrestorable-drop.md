# ADR 0143: Name an ended conversation after an unrestorable drop

Status: accepted (2026-12-29)

## Context

After an accepted stream ended with no answer, the room looked up committed turns. Restore returned no turns both when the question was never stored and when the session had expired, closed, or left the live snapshot. The room then said the outcome was unknown and offered Ask again. The next ask failed because the conversation had already ended.

## Decision

Restore now reports whether the session can still be read. If the dropped request is not among the committed turns and the session can no longer restore, the room uses `session_unavailable` and Start again. An uncommitted drop on an open session stays unknown.

## Consequences

- Ask again is not offered after a conversation that can no longer restore.
- Reload restore still uses `openTalk`, which starts or reuses a session as before.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
