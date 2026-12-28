# ADR 0219: Typed and spoken asks wait while goodbye is being confirmed

Status: accepted (2026-12-29)

## Context

Ask again already hid while goodbye was waiting. The composer stayed on screen because the room was still ready. Typed send, chips, retry, hold-to-talk, and a hands-free transcript could still start a new question while the goodbye request was in flight.

## Decision

Typed, chip, retry, hold-to-talk, and `ask()` wait while goodbye is being confirmed. After an unconfirmed goodbye, typed asks stay available so the listener can start the new question ADR 0201 already expects.

## Consequences

- A new question cannot start while the goodbye request is in flight.
- An unconfirmed goodbye still leaves the listener able to ask again.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
