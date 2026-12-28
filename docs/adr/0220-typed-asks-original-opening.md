# ADR 0220: Typed asks wait while an original recording is opening

Status: accepted (2026-12-29)

## Context

Ask again already hid while an original recording was opening. Typed send, chips, retry, and hold-to-talk starts still ignored that wait. After a drop, Send could start a question and cancel the opening clip.

## Decision

Typed, chip, retry, and hold-to-talk starts wait until the original recording has finished opening, the same way Ask again already waits.

## Consequences

- The listener cannot start a typed or hold-to-talk question while an original recording is still opening.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
