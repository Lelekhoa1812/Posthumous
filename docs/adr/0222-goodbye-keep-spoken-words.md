# ADR 0222: Spoken words stay while goodbye is being confirmed

Status: accepted (2026-12-29)

## Context

Typed and spoken asks already waited while goodbye was being confirmed. Hands-free stayed on. A finished transcript could still reach `ask()`. `ask()` returned, and the spoken words were not written to the composer.

## Decision

While goodbye is being confirmed, spoken words stay in the composer. The status line keeps the goodbye-waiting sentence.

## Consequences

- If goodbye cannot be confirmed, the listener can still send the words they spoke during that wait.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
