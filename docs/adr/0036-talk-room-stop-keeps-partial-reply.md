# ADR 0036: Stop keeps a partial reply that already arrived

Status: accepted (2026-12-28)

## Context

The talk room streams verified lines while a question is still being answered. Stop marked every waiting exchange as cancelled, including one that already showed lines. The lines stayed on screen, but Copy, Quote, and Save treated the reply as missing. The chat-experience rule for a cancelled turn is to keep the partial reply and mark it stopped.

## Decision

If Stop, a thinking barge-in, or a new question ends a waiting exchange that already has lines, the exchange stays marked Stopped and the lines stay. Copy, Quote, and Save remain available for that partial reply. Crisis wording stays closed. A stop with no lines is still cancelled.

## Consequences

- Ask again still appears after a stop.
- Production is not deployed while the live site returns HTTP 402.
- This is a talk-room change. It does not alter the answer pipeline.
