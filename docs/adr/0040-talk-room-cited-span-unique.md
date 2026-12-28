# ADR 0040: Mark a cited span only when it is unique in the window

Status: accepted (2026-12-28)

## Context

The citation sheet marks the cited span with the first `indexOf` match (ADR 0024). The window is whitespace-collapsed, so offsets from the story text do not map onto the window. If the same words appear twice, the first match can mark the wrong occurrence.

## Decision

The sheet marks the cited span only when those words appear once in the window. If they appear more than once, the window is shown unmarked.

## Consequences

- A unique cited span is still marked.
- Production is not deployed while the live site returns HTTP 402.
- This is a talk-room change. It does not alter the answer pipeline.
