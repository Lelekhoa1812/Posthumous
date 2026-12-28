# ADR 0032: A finished rate-limit wait says the listener can ask again

Status: accepted (2026-12-28)

## Context

ADR 0031 showed remaining seconds beside a still wait sentence. When the wait ended, Try again appeared, but the status line still told the listener to wait. That left the ready state silent.

## Decision

Once remaining seconds reach zero, the status line says the listener can ask again. The wait sentence stays while seconds remain.

## Consequences

- Try again still appears only after the wait ends.
- Production is not deployed while the live site returns HTTP 402.
- This is a talk-room change. It does not alter the answer pipeline.
