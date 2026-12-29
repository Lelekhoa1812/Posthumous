# ADR 0231: Original-clip playback start stops AI playback

Status: accepted (2026-12-29)

## Context

T316 stopped a playing original recording when Hear again started. During original-clip opening, `playingOriginal` is still null, so Hear again could start AI playback while the opening continued. When that opening later started the original recording, the AI reply could still be playing.

## Decision

When original-clip playback starts, AI playback stops so there is one voice. Hear again does not have to wait for the opening to finish.

## Consequences

- The listener hears the original recording without an overlapping AI reply if Hear again started during opening.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
