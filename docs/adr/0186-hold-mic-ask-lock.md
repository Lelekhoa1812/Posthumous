# ADR 0186: A typed ask waits while hold-to-talk opens the microphone

Status: accepted (2026-12-29)

## Context

Hold-to-talk waited on `getUserMedia` while the room stayed ready. A typed question could start during that wait. When the microphone opened, recording could then hide Stop while the question was still in flight.

## Decision

While hold-to-talk is opening the microphone, a typed question, chip, retry, Ask again, and Send wait. After the microphone opens, recording starts only if the hold is still current and the room is still ready.

## Consequences

- A listener cannot start a second question while hold-to-talk is still opening the microphone.
- Recording does not replace a waiting question or hide Stop.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
