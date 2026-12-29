# ADR 0235: Clearing Play reply clears the autoplay recovery note

Status: accepted (2026-12-29)

## Context

T321 to T323 dropped a recorded autoplay extra when Play reply was withdrawn. The ordinary autoplay recovery sentence could still stay on the status line after turning Hear replies off, or after a later answer started. That sentence invited the listener to select Play reply after that control was gone.

## Decision

When AI playback stop or answer playback start clears Play reply, the current autoplay recovery note is cleared if it is still the status sentence.

## Consequences

- The listener is not asked to select Play reply after that control was withdrawn.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
