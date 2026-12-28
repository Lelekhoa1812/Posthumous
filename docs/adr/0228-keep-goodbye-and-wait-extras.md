# ADR 0228: Goodbye keeps its wait sentence, and emptying the composer keeps a still-needed miss or failure

Status: accepted (2026-12-29)

## Context

T305 named wait extras when an opening original recording stopped. Say goodbye then stopped that opening and could replace “Saying goodbye…” with those extras. A second Play tap during opening cleared the recorded extras. Emptying the composer after a drop-first extras note also cleared a still-needed miss or failure sentence.

## Decision

When goodbye has started, stopping an opening original recording keeps “Saying goodbye…” and leaves recorded extras for the goodbye wait exit. A second Play tap during the same opening keeps those extras. Emptying the composer removes a drop or check-words sentence and keeps a following miss or failure sentence.

## Consequences

- The listener still sees that goodbye is being confirmed, and still sees a miss or failure after the typed words are cleared.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
