# ADR 0041: Thinking barge-in uses the same cleanup as Stop

Status: accepted (2026-12-28)

## Context

Stop cancels prefetch, marks a spoken turn stopped, and clears the thinking timer. A barge-in while the answer was still being prepared aborted the turn and asked the server to cancel, but left prefetch and the thinking timer running.

## Decision

A thinking barge-in now uses the same cleanup as Stop: cancel prefetch, mark the spoken turn stopped, and clear the thinking start time.

## Consequences

- Ask again still appears after the barge-in.
- Production is not deployed while the live site returns HTTP 402.
- This is a talk-room change. It does not alter the answer pipeline.
