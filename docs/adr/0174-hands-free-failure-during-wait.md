# ADR 0174: Hands-free failure notes stay visible while thinking or restoring

Status: accepted (2026-12-29)

## Context

Hands-free stays on while a question is thinking, and while a restore lookup is in flight. If the microphone or the voice detector then fails, the room turns hands-free off and writes a failure note. While thinking, the status line showed a note only when it was on a short allowlist. Those failure notes were outside that allowlist, so the wait sentence hid the failure.

## Decision

Hands-free failure notes stay visible on the thinking and restore status line. Elapsed seconds stay visible beside them.

## Consequences

- The listener is told at once that hands-free stopped, and can hold to talk or type.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
