# ADR 0038: Ask again after a request conflict

Status: accepted (2026-12-28)

## Context

A talk-room `request_conflict` means the same request id was reused with a different question, or two turns collided. The status line asked the listener to send again, but Try again was hidden and Ask again was only offered after Stop. Retrying with the same request id would conflict again.

## Decision

After a request conflict, the room offers Ask again. That sends the same words with a new request id.

## Consequences

- Try again still reuses the original request id, so it stays hidden for a conflict.
- Production is not deployed while the live site returns HTTP 402.
- This is a talk-room change. It does not alter the answer pipeline.
