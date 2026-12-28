# ADR 0225: Named waits stay honest after a miss, fail, or unconfirmed goodbye

Status: accepted (2026-12-29)

## Context

T285–T289 kept named goodbye and original-opening waits through a finished transcript, copy, quote, and hands-free toggle. An unconfirmed goodbye could still hide that goodbye was not confirmed. A missed transcript, transcription status, original-clip fail, hands-free failure, or voice note could still replace the named wait.

## Decision

An unconfirmed goodbye still names that goodbye was not confirmed. A missed transcript keeps the named wait. The ready status line prefers that named wait over the transcription sentence. Original-clip fail names dropped spoken words when the composer was occupied. Hands-free failure and voice notes keep the named wait.

## Consequences

- The listener is still told why Send is unavailable, and still told to try goodbye again.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
