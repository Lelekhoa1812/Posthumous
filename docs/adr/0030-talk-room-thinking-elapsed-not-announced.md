# ADR 0030: Thinking elapsed seconds stay visible and are not announced

Status: accepted (2026-12-28)

## Context

ADR 0023 put elapsed seconds into the talk-room status line so a waiting listener can see that work is still running. That status line is a polite live region. Rewriting it every second made a screen reader announce the thinking sentence again for each tick. The chat-experience rule is to announce thinking once, at start, and never per token or per tick.

## Decision

The live region keeps the thinking sentence still. Elapsed seconds stay on screen beside that sentence, marked `aria-hidden`, so a sighted listener still sees the wait and assistive technology hears the thinking line once.

## Consequences

- Stop, Escape, and the answering state are unchanged.
- Production is not deployed while the live site returns HTTP 402.
- This is a talk-room change. It does not alter the answer pipeline.
