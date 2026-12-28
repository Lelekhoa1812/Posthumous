# ADR 0215: Repair, complaint, or acknowledgement clears a composer-wait note

Status: accepted (2026-12-29)

## Context

Ask again hid while the status note was check-words, kept typed words, or late kept spoken words. Repair, complaint, or acknowledgement could empty the composer and clear the composer-wait flag, while that wait note stayed. Ask again then stayed hidden even though the waiting words were gone.

## Decision

When those routes empty the composer, the same wait-note clear used by textarea edits also runs. Ask again can return if the drop is still the current issue.

## Consequences

- The listener is not left without Ask again after a repair empties waiting composer words.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
