# ADR 0167: Copy and quote confirmations stay visible while thinking or restoring

Status: accepted (2026-12-29)

## Context

Copy, quote, save, and Hear again can open for waiting verified lines, including during restore. Copy and quote then write a confirmation note. While the room was thinking or restoring, the status line showed only a short allowlist of notes, so those confirmations stayed hidden until the wait ended.

## Decision

Copy and quote confirmations stay visible on the thinking and restore status line.

## Consequences

- The listener hears that a copy or quote happened during the wait.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
