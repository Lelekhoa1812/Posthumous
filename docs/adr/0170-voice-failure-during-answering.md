# ADR 0170: Voice failure notes stay visible while the reply is still arriving

Status: accepted (2026-12-29)

## Context

The first verified spoken line can start playing while the room is still thinking. If that playback fails, hits the daily voice quota, or is blocked by autoplay, the room writes a voice note. While thinking, the status line showed a note only when it was on a short allowlist. Those voice notes were outside that allowlist, so the line stayed on answering or recovery and the listener heard silence without being told the voice had failed.

## Decision

Voice failure, voice quota, and autoplay notes stay visible on the thinking and restore status line. Elapsed seconds stay visible beside them.

## Consequences

- The listener is told at once that the voice could not play, while the reply can still be read.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
