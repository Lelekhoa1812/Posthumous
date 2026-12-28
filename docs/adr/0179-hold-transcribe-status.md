# ADR 0179: Hold-to-talk names transcription after release

Status: accepted (2026-12-29)

## Context

After the listener released hold-to-talk, the room set the phase back to ready and then waited on transcription. The status line looked idle, so the wait had no name. A later hold could also start while the first transcription was still in flight, and the earlier transcript could still land.

## Decision

While hold-to-talk is transcribing and the room is ready, the status line names transcription. A transcript is kept only when no later hold has started.

## Consequences

- The listener can see that the spoken words are still being read after release.
- A stale transcript from an earlier hold does not replace a later recording.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
