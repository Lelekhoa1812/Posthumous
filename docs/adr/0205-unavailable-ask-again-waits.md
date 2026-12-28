# ADR 0205: Unavailable-search Ask again waits during the same listener actions

Status: accepted (2026-12-29)

## Context

After the stories could not be searched, Ask again stayed on screen while spoken words were being read, while goodbye was waiting or unconfirmed, while new or kept composer words were waiting to be sent, and while an original recording was opening. The listener could resend the unavailable question during those waits.

## Decision

Unavailable-search Ask again stays hidden during the same waits that already hide failed-question Ask again: transcription, goodbye waiting or unconfirmed, check-words or kept typed words, and original-clip opening.

## Consequences

- The listener is not invited to resend an unavailable question while a later listener action is still in progress.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
