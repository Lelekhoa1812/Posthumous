# ADR 0199: Hands-free transcription is named on the status line

Status: accepted (2026-12-29)

## Context

Hold-to-talk already named transcription on the status line after release. Hands-free transcription was named only on the hands-free indicator. A leftover stop could still sit on the status line while the room was reading the spoken words.

## Decision

While hands-free is reading spoken words and the room is ready, the status line says the room is reading those words.

## Consequences

- The status line and the hands-free indicator both name transcription.
- A leftover stop no longer sits on the status line during that wait.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
