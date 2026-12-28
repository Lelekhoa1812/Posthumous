# ADR 0175: Missed-speech notes stay visible while thinking or restoring

Status: accepted (2026-12-29)

## Context

Hands-free stays on while a question is thinking, and while a restore lookup is in flight. If a spoken turn cannot be transcribed, the room writes a missed-speech note. While thinking, the status line showed a note only when it was on a short allowlist. The missed-speech note was outside that allowlist, so the wait sentence hid it.

## Decision

Missed-speech notes stay visible on the thinking and restore status line. Elapsed seconds stay visible beside them.

## Consequences

- The listener is told at once that the words were not caught, and can try again or type.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
