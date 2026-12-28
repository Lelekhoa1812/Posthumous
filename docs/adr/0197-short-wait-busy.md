# ADR 0197: The talk room is busy while an original recording opens or goodbye is confirmed

Status: accepted (2026-12-29)

## Context

The room was marked busy while opening, thinking, or reading spoken words. Opening an original recording and confirming goodbye were named on the status line, but the room was not marked busy during those waits.

## Decision

The talk room is busy while an original recording is opening and while goodbye is being confirmed.

## Consequences

- Assistive technology can treat those named waits as in-progress work.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
