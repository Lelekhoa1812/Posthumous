# ADR 0153: Restore success updates blocked, held, and paused playback

Status: accepted (2026-12-29)

## Context

A streamed answer updates autoplay recovery, a barge-in hold, and a local pause so later lines belong to the complete turn. A restore hit merged the committed view into running playback and left those recovery paths on the partial early view.

## Decision

A successful drop restore updates blocked, held, and paused playback with the committed view, the same way a streamed answer does.

## Consequences

- Play after a blocked first line can continue through the rest of the restored reply.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
