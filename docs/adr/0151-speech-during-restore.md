# ADR 0151: Hands-free speech waits during a restore lookup

Status: accepted (2026-12-29)

## Context

Typed asks already wait while a dropped answer is being restored. Hands-free speech still treated a finished transcript as a new question. The ask was then refused, the spoken words were dropped, and a barge-in could stop playback that the lookup was about to continue.

## Decision

While a restore lookup is in flight, hands-free speech is not treated as a new question, a barge-in does not stop kept playback, and the spoken words stay in the composer if it is empty.

## Consequences

- A listener who speaks during restore does not lose those words.
- Early playback kept across the lookup is not cut by a refused spoken ask.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
