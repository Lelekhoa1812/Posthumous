# ADR 0234: stopVoice drops a recorded autoplay extra before naming original-clip wait extras

Status: accepted (2026-12-29)

## Context

T321 dropped a recorded autoplay extra when AI playback stopped. `stopVoice` still stopped the opening original recording first, so the wait exit could name that extra after Play reply was already being withdrawn. Turning Hear replies off during that opening was the visible path.

## Decision

`stopVoice` stops AI playback first, then stops the opening original recording. The recorded autoplay extra is dropped before the wait exit names extras.

## Consequences

- The listener is not asked to select Play reply after turning Hear replies off during original-clip opening.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
