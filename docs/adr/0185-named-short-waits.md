# ADR 0185: Short talk-room waits are named

Status: accepted (2026-12-29)

## Context

Hold-to-talk waited on the microphone, an original recording waited on its fetch, and goodbye waited on confirmation. Those waits had named failures and no named in-flight sentence, so the status line looked idle.

## Decision

The status line names the hold-to-talk microphone start, the original recording fetch, and the goodbye confirmation while each wait is in flight. Existing failure sentences stay.

## Consequences

- The listener can see that the room is still working during those short waits.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
