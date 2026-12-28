# ADR 0223: Original-clip opening stays named after spoken words are kept

Status: accepted (2026-12-29)

## Context

T282 kept spoken words while an original recording was opening, then wrote the late-spoken kept sentence. That sentence says a waiting question stays. During original-clip opening, no question is waiting.

## Decision

While the original recording is still opening, the status line keeps the original-opening sentence. After playback starts, if the composer still holds those words, the status line asks the listener to check the words, then send.

## Consequences

- The listener is not told that a waiting question stays when the original recording is still opening.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
