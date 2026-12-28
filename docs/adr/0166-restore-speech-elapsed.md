# ADR 0166: Elapsed seconds stay visible with restore-speech notes

Status: accepted (2026-12-29)

## Context

Elapsed seconds stayed visible while the status line named restore recovery. After the listener spoke during restore, the more specific kept-speech or dropped-speech note replaced that recovery sentence and hid the seconds, so the wait could look frozen.

## Decision

Elapsed seconds stay visible while those restore-speech notes are showing and the lookup is still in flight.

## Consequences

- A restore wait still shows how long the listener has been waiting after they speak.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
