# ADR 0123: Starter and suggestion chips wait until the talk session is open

Status: accepted (2026-12-29)

## Context

Start again clears `sessionId` while the room reopens. Hold-to-talk already stays disabled until a session exists. Starter and suggestion chips stayed tappable, and `ask()` then returned with no notice.

## Decision

Starter chips and follow-up suggestion chips stay disabled while `sessionId` is null, the same way hold-to-talk already waits. Citation, crisis, credential, persona, and current-belief gates are unchanged.

## Consequences

- A chip tap during Start again reopen no longer looks available and then does nothing.
- This is talk-room honesty work and does not need a side-by-side VI eval. Production is not deployed while the live site returns HTTP 402.
