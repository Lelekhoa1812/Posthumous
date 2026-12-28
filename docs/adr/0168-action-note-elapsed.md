# ADR 0168: Elapsed seconds stay visible with copy and quote confirmations

Status: accepted (2026-12-29)

## Context

Copy and quote confirmations now stay visible while the room is thinking or restoring. Those notes replaced the thinking or recovery sentence and hid elapsed seconds, so the wait could look frozen after a copy or quote.

## Decision

Elapsed seconds stay visible while those copy and quote confirmations are showing and the room is still waiting.

## Consequences

- A wait still shows how long the listener has been waiting after they copy or quote.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
