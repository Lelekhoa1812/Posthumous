# ADR 0230: Hear again and a spoken repair stop a playing original recording

Status: accepted (2026-12-29)

## Context

T315 kept one voice when a second Play tap stopped Hear again during original-clip opening. After that opening finished, the original recording could still be playing while Hear again or a spoken repair started the AI reply. Original playback uses `playingOriginal`, so `speaking` is usually null and those paths did not stop the original clip.

## Decision

Hear again stops a playing original recording before starting AI playback. A spoken repair also stops a playing original recording before replaying the last answer.

## Consequences

- The listener hears one voice when Hear again or a spoken repair starts after an original recording is already playing.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
