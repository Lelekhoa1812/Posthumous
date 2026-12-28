# ADR 0156: Hands-free does not say it is listening during restore

Status: accepted (2026-12-29)

## Context

Hands-free speech waits while a dropped answer is restored. The hands-free indicator still said “Listening. Talk, then pause when you are done.” That invited speech the room would not send as a new question.

## Decision

While a restore lookup is in flight, the hands-free indicator uses the thinking sentence instead of the listening sentence.

## Consequences

- The room no longer invites a new spoken question while it is recovering the previous answer.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
