# ADR 0211: Unavailable-search Ask again waits while a later failed question offers Ask again

Status: accepted (2026-12-29)

## Context

After an unavailable search, a later question could fail or be stopped. The dock then showed two identical Ask again buttons: one resent the later failed question, and the other resent the earlier unavailable search.

## Decision

Unavailable-search Ask again is offered only when that unavailable answer is still the latest this-visit outcome. A later failed question hides it.

## Consequences

- The listener sees one Ask again for the latest failed question, not two identical retries for different questions.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
