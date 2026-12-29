# ADR 0232: Answer playback start stops a playing original recording, and original start drops a leftover autoplay extra

Status: accepted (2026-12-29)

## Context

T318 stopped AI playback when an original recording started. A later answer could still start AI playback while that original recording was already playing. T318 also cleared a blocked Hear again, so a recorded autoplay sentence could remain after Play reply was gone.

## Decision

When answer playback starts, a playing original recording stops so there is one voice. When original-clip playback start clears a blocked Hear again, the recorded autoplay extra is dropped so the status line does not invite a missing Play reply control.

## Consequences

- The listener hears one voice when a later answer starts, and is not asked to select Play reply after that control was withdrawn.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
