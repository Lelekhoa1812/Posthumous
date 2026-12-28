# ADR 0214: Unavailable-search Ask again waits beside a leftover-stop current note

Status: accepted (2026-12-29)

## Context

Failed-question Ask again already hid while a leftover-stop current note was the status sentence. Unavailable-search Ask again did not. After an unavailable search, a later stop, and a hands-free failure, the earlier Ask again could sit beside that failure sentence.

## Decision

Unavailable-search Ask again hides during the same leftover-stop current notes that already hide failed-question Ask again.

## Consequences

- The dock does not offer an earlier unavailable-search retry beside a leftover-stop current note.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
