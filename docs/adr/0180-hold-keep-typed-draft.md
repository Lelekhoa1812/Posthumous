# ADR 0180: A hold-to-talk transcript keeps typed words

Status: accepted (2026-12-29)

## Context

After hold-to-talk release, the listener could type while transcription was still in flight. When the transcript arrived, it replaced the composer, so the typed words were lost and the status line asked the listener to check the spoken words.

## Decision

If the composer already has typed words when a hold-to-talk transcript arrives, the typed draft stays and the status line names that the spoken words were not kept. An empty composer still receives the transcript.

## Consequences

- Typed follow-up words are not overwritten by a late hold-to-talk transcript.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
