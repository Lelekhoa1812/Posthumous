# ADR 0233: Clearing Play reply drops a recorded autoplay extra

Status: accepted (2026-12-29)

## Context

T320 dropped a recorded autoplay extra when original-clip playback started. Stopping AI playback, or starting a later answer, could still clear Play reply while that extra remained. A later original-clip fail or stop could then invite the listener to select a missing Play reply control.

## Decision

When AI playback stop or answer playback start clears Play reply, a recorded autoplay extra is dropped.

## Consequences

- The listener is not asked to select Play reply after that control was withdrawn.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
