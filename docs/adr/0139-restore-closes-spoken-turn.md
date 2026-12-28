# ADR 0139: Close a restored spoken turn after an unknown drop

Status: accepted (2026-12-29)

## Context

After a spoken question, the talk room keeps that question open until the answer is heard. A committed drop restore showed the stored lines and left the spoken turn open. Later speech in the continuation window could join the restored question and ask again.

## Decision

A successful drop restore closes that spoken question. Later speech is a new question. The room still does not ask again.

## Consequences

- A restored committed answer cannot be superseded as an unfinished spoken turn.
- This does not auto-replay an uncommitted drop.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
