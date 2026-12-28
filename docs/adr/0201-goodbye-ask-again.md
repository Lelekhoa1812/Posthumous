# ADR 0201: Ask again stays off while goodbye is waiting or unconfirmed

Status: accepted (2026-12-29)

## Context

Goodbye cleared a leftover stop, then Stop wrote that stop back. Ask again could return beside “Saying goodbye…” and beside an unconfirmed goodbye.

## Decision

After goodbye stops a waiting question, a leftover stop is cleared again. Ask again stays hidden while goodbye is waiting or unconfirmed.

## Consequences

- The listener is not invited to resend a stopped question while trying to leave.
- If goodbye cannot be confirmed, the unconfirmed-goodbye sentence stays, and Ask again stays off until the listener starts a new question.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
