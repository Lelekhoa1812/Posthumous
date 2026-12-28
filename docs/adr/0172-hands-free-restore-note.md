# ADR 0172: Hands-free matches a more specific restore note

Status: accepted (2026-12-29)

## Context

During restore, the status line can show a more specific note, such as kept speech, dropped speech, a copy confirmation, or a voice failure. The hands-free indicator still used only the recovery sentence. The two lines disagreed.

## Decision

While a restore lookup is in flight, the hands-free indicator uses the same status sentence as the status line when that sentence is more specific than recovery.

## Consequences

- Hands-free and the status line name the same wait.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
