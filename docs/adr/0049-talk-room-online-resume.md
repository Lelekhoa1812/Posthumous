# ADR 0049: A returned connection says the listener can try again

Status: accepted (2026-12-28)

## Context

When a question failed because the connection dropped, the room kept the network error even after the browser came back online. Try again was already available, but the status line still said the connection had dropped.

## Decision

The room watches `online` and `offline`. After a network failure, once the browser is online again, the status line says the connection is back and the listener can try again. Try again stays available.

## Consequences

- Production is not deployed while the live site returns HTTP 402.
- This is a talk-room change. It does not alter the answer pipeline.
