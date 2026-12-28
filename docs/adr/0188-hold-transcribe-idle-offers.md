# ADR 0188: Idle offers wait while hold-to-talk is still using the microphone

Status: accepted (2026-12-29)

## Context

After hold-to-talk release, the room returned to ready while the released words were still being read. The silence nudge and break offer waited for hands-free transcription, and they did not wait for hold-to-talk transcription. Those offers could appear beside “Reading your words…”. The same idle offers could also appear while hold-to-talk was still opening the microphone.

## Decision

The silence nudge and break offer wait while hold-to-talk is opening the microphone or reading the released words.

## Consequences

- Idle offers no longer appear beside a hold-to-talk microphone wait or transcription wait.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
