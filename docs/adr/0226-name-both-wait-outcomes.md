# ADR 0226: After a named wait, name both the wait outcome and what happened during it

Status: accepted (2026-12-29)

## Context

T290–T294 kept named waits honest, then named only one outcome after the wait. An unconfirmed goodbye no longer named dropped spoken words. Original-clip fail could hide that the clip could not play. A missed transcript, hands-free failure, or voice note during the wait was never named after the wait. Listening still covered an original-opening wait.

## Decision

After an unconfirmed goodbye or original-clip fail, the status line names both the wait outcome and any dropped spoken words, missed transcript, or failure that happened during the wait. Listening still names an original-opening wait.

## Consequences

- The listener is told both why the wait ended and what happened to their spoken words or voice.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
