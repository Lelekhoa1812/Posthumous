# ADR 0037: Jump to latest when the reader has left the end

Status: accepted (2026-12-28)

## Context

The talk room follows new lines only when the reader is already at the end (ADR 0024). After scrolling up to re-read, new lines arrive off-screen and the reader has no control to return.

## Decision

When the reader is not following the end and the transcript has at least one exchange, the room shows Jump to latest. Activating it returns to the end and resumes following.

## Consequences

- Following still does not yank a reader who has scrolled up.
- Production is not deployed while the live site returns HTTP 402.
- This is a talk-room change. It does not alter the answer pipeline.
