# ADR 0146: Play a this-visit restored spoken answer

Status: accepted (2026-12-29)

## Context

Reload restore stays silent. A drop restore is different: the reply arrived in this visit, the listener was waiting, and voice may still be on. The restore path showed the committed lines and did not play them.

## Decision

After a successful drop restore, play the restored view through the same path as a streamed answer, unless voice is off, a line already started playing, the listener is speaking, held, or locally paused, or the reply is a crisis. Reload restore stays silent.

## Consequences

- A voice-on listener can hear a committed reply that the stream dropped before any line arrived.
- An answer whose first line already started is not played again from the beginning.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
