# ADR 0031: Rate-limit wait shows remaining seconds without announcing every tick

Status: accepted (2026-12-28)

## Context

The talk turn route returns HTTP 429 with `Retry-After`. The talk room already used that header to enable Try again, but the status line still said to wait a minute and gave no remaining time. Putting the countdown into the polite live region would announce a new sentence every second, the same problem ADR 0030 fixed for thinking.

## Decision

The live region keeps a still wait sentence. Remaining seconds stay on screen beside that sentence, marked `aria-hidden`. Try again still appears only after the wait ends.

## Consequences

- The turn route still returns `Retry-After` from the one-minute window.
- Production is not deployed while the live site returns HTTP 402.
- This is a talk-room change. It does not alter the answer pipeline.
