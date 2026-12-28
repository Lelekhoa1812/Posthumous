# ADR 0190: The talk room is busy while spoken words are still being read

Status: accepted (2026-12-29)

## Context

The room marked itself busy while opening or answering. Hands-free transcription, hold-to-talk microphone start, and hold-to-talk transcription were named on screen, and the room was not marked busy during those waits.

## Decision

The room is busy while hands-free is reading spoken words, or while hold-to-talk is opening the microphone or reading the released words.

## Consequences

- Assistive technology can treat those transcription waits as busy work.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
