# ADR 0227: Combined wait-exit notes stay visible, and emptying the composer keeps the wait outcome

Status: accepted (2026-12-29)

## Context

T295–T299 joined a wait-outcome sentence with a drop, miss, or failure. Exact-note matching then hid those combined sentences during thinking, hid elapsed seconds, left a concatenated drop sentence after the composer was emptied, and let listening cover goodbye waiting and original-clip fail. Stopping an opening original recording also left the opening sentence and any recorded extras unnamed. A successful Hear again resume during a named wait still recorded the earlier autoplay block. The silence nudge and break offer still ran during goodbye confirmation, original-clip opening, and hands-free start.

## Decision

A combined wait-exit note stays visible when its first sentence is a named wait or listener action. Listening names goodbye waiting and original-clip fail. Emptying the composer clears a drop or check-words sentence and keeps a still-needed wait-outcome sentence. Stopping or discarding an opening original recording names recorded extras. A successful Hear again resume clears a recorded autoplay block. The silence nudge and break offer wait during goodbye confirmation, original-clip opening, and hands-free start.

## Consequences

- The listener still sees the wait outcome and what happened during that wait, including while thinking or listening.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
