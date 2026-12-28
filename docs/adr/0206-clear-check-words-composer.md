# ADR 0206: Clearing the composer ends a check-words wait

Status: accepted (2026-12-29)

## Context

After a drop, hold-to-talk could write “Check the words, then send.” Ask again stayed hidden while that note remained. Clearing the composer without sending left the note in place, so Ask again did not return even though ADR 0202 said it could return after those words were sent or cleared.

## Decision

Emptying the composer clears a check-words or kept-typed-words note. Ask again can then return if the drop is still the current issue.

## Consequences

- The promised Ask again returns after the listener clears waiting composer words.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
