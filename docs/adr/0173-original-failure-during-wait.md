# ADR 0173: Original recording failure notes stay visible while thinking or restoring

Status: accepted (2026-12-29)

## Context

An earlier answered line can still offer the original recording while a later question is thinking, or while a restore lookup is in flight. If that recording fails, the room writes an original-failure note. While thinking, the status line showed a note only when it was on a short allowlist. The original-failure note was outside that allowlist, so the wait sentence hid the failure.

## Decision

Original recording failure notes stay visible on the thinking and restore status line. Elapsed seconds stay visible beside them.

## Consequences

- The listener is told at once that the original recording could not play, while the words can still be read.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
