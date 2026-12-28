# ADR 0183: Late spoken words name a recording while hold-to-talk is listening

Status: accepted (2026-12-29)

## Context

A late hands-free transcript can arrive while hold-to-talk is recording. The kept-speech sentence said a waiting question stays, and the listening status line hid that sentence.

## Decision

While the room is recording, kept late speech names the recording. The listening status line shows that kept or dropped sentence.

## Consequences

- The listener is not told a waiting question stays when the room is still recording.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
