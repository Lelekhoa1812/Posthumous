# ADR 0161: Copy, quote, save, and Hear again for waiting verified lines

Status: accepted (2026-12-29)

## Context

A drop can leave verified lines on a still-waiting exchange. Copy, quote, save, and Hear again stayed closed until restore wrote answered or failed.

## Decision

Those actions open for a waiting exchange that already has verified non-crisis lines, including during a restore lookup.

## Consequences

- A listener can copy or hear verified lines that already arrived, without waiting for the lookup to finish.
- Crisis wording stays closed.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
