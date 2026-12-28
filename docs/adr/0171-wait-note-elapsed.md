# ADR 0171: Elapsed seconds stay visible with still-working, holding, and misunderstanding notes

Status: accepted (2026-12-29)

## Context

Elapsed seconds stayed visible for thinking, answering, recovery, restore-speech, copy, and quote. Still-working, holding, and misunderstanding notes can also replace the wait sentence during an active wait. Those notes hid the seconds, so the wait could look frozen.

## Decision

Elapsed seconds stay visible while those still-working, holding, and misunderstanding notes are showing and the room is still waiting.

## Consequences

- A wait still shows how long the listener has been waiting after those notes.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
