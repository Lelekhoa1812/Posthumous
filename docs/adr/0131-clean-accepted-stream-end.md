# ADR 0131: A clean accepted stream end is an unknown outcome

Status: accepted (2026-12-29)

## Context

ADR 0128 labels a thrown drop after accept as `turn_unknown`. If the stream ends cleanly with no answer and no error event, the room still fell through to `turn_failed`. After accept, that end does not prove the turn failed.

## Decision

If the stream ends with no answer and no named code, an accepted turn is `turn_unknown`. A stream that ends before accept stays `turn_failed`. Ask again still uses a new request id. Citation, crisis, credential, persona, and current-belief gates are unchanged.

## Consequences

- A clean accepted end now uses the unknown-outcome copy.
- This is talk-room honesty work and does not need a side-by-side VI eval. Production is not deployed while the live site returns HTTP 402.
