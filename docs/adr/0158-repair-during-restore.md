# ADR 0158: Repair and complaint wait during a restore lookup

Status: accepted (2026-12-29)

## Context

Hands-free speech during restore no longer started a new question. Repair, complaint, pause, and a short “what?” still ran first. “Sorry, what?” could replay the previous answered reply and stop kept playback of the current dropped answer.

## Decision

While a restore lookup is in flight, repair, complaint, pause, and short-sound repair wait. The spoken words are kept or announced the same way as other restore speech. Kept playback stays running.

## Consequences

- A repair during restore cannot play an earlier answer over the reply being recovered.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
