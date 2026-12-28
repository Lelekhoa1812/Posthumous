# ADR 0100: Keep the talk controls on screen while Start again reopens the room

Status: accepted (2026-12-28)

## Context

Start again keeps earlier lines on screen, then clears `sessionId` while the room opens again. The hands-free row and the composer were gated on `sessionId`, so those controls disappeared until the new session arrived.

## Decision

The hands-free row and the composer stay visible while the room is opening, including the first open and Start again. Send, hold-to-talk, and the hands-free toggle stay disabled until a session id is present. Visit memory and goodbye still wait for the session.

## Consequences

- Starting again no longer hides the ask controls while the room reopens.
- A question cannot be sent until the new session is open.
- Production is not deployed while the live site returns HTTP 402. Browser verification of the signed-in room was not run.
