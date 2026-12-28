# ADR 0039: A failed question shows its error beside the question

Status: accepted (2026-12-28)

## Context

When a talk-room question failed, the error appeared only on the status line under the transcript. The failed question itself stayed unmarked, so a later scroll could hide which question did not finish.

## Decision

A failed exchange that is not a stop shows the same error sentence beside that question. Stopped questions keep the Stopped mark.

## Consequences

- The status line still shows the current room issue.
- Production is not deployed while the live site returns HTTP 402.
- This is a talk-room change. It does not alter the answer pipeline.
