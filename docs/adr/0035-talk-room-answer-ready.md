# ADR 0035: A finished answer is announced once

Status: accepted (2026-12-28)

## Context

When an answer finished, the talk-room status line went silent unless another note was already showing. The chat-experience rule is to announce done once, without reading the reply token by token.

## Decision

After an answer arrives, an empty status line, or the still-working note, becomes "The answer is ready." A different note the listener still needs is kept.

## Consequences

- The reply text itself is not announced by this status line.
- Production is not deployed while the live site returns HTTP 402.
- This is a talk-room change. It does not alter the answer pipeline.
