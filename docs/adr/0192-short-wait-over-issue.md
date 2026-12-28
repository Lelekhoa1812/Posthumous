# ADR 0192: A named short wait stays on the status line over a leftover issue

Status: accepted (2026-12-29)

## Context

Hold-to-talk microphone start, original-recording fetch, and goodbye confirmation write named wait sentences. When an earlier issue was still showing, the status line kept that earlier sentence and hid the wait.

## Decision

While one of those short waits is in flight, the status line shows the wait sentence even if a leftover issue is present.

## Consequences

- The listener hears the current wait, including after a stopped question.
- Existing failure sentences stay after the wait ends.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
