# ADR 0216: Ask again waits while restore-kept spoken words remain

Status: accepted (2026-12-29)

## Context

Hands-free speech during a restore lookup is kept in the composer and is not sent. If the lookup missed, the restore note was cleared and Ask again appeared while those kept spoken words were still waiting to be sent.

## Decision

The composer-wait flag starts when restore keeps or drops spoken words into the composer. Ask again stays hidden while that flag is set and the composer still holds words.

## Consequences

- The listener is not invited to resend a dropped question while restore-kept spoken words wait to be sent.
- ADR 0157 still requires the restore announcement. It does not require Ask again beside those kept words.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
