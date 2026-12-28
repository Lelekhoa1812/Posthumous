# ADR 0157: Announce spoken words kept during restore

Status: accepted (2026-12-29)

## Context

Hands-free speech during a restore lookup is kept in the composer and is not sent. The room did not say that. A listener could think the words were lost, or that a new question had started.

## Decision

When speech is kept during a restore lookup, the status line says the words are in the composer and the previous answer is still being recovered.

## Consequences

- A listener can see that the spoken words were kept and were not asked.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
