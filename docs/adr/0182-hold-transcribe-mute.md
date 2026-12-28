# ADR 0182: Hands-free stays muted until hold-to-talk transcription finishes

Status: accepted (2026-12-29)

## Context

Hold-to-talk mutes hands-free while the button is held. On release, the room unmuted hands-free before the released words had been transcribed. Hands-free could then hear a new utterance and send it while the hold transcript was still in flight.

## Decision

Hands-free stays muted until the current hold-to-talk transcription finishes. A later hold keeps the mute. Discarded or empty recordings unmute without starting transcription.

## Consequences

- Hands-free cannot send a new question while the released hold-to-talk words are still being read.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
