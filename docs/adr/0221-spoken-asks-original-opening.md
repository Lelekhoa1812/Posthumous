# ADR 0221: Spoken asks wait while an original recording is opening

Status: accepted (2026-12-29)

## Context

Typed asks already waited while an original recording was opening. Hands-free stayed on. A finished transcript could still call `ask()`, and `ask()` cancelled the opening clip.

## Decision

`ask()` waits while an original recording is opening. Spoken words that arrive during that wait stay in the composer, the same way a late transcript already keeps words.

## Consequences

- A spoken question cannot cancel an original recording that is still opening.
- The listener's spoken words stay available to send after the clip starts or fails.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
