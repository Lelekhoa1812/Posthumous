# ADR 0184: Ask differently keeps typed words

Status: accepted (2026-12-29)

## Context

Ask differently filled the composer with the previous question. If the listener had already typed a follow-up, those words were replaced.

## Decision

If the composer already has typed words, Ask differently keeps that draft and names that the previous question was not put in the composer. An empty composer still receives the previous question.

## Consequences

- Typed follow-up words are not overwritten by Ask differently.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
