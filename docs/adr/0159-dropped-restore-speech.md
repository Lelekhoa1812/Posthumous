# ADR 0159: Announce restore speech that was not kept

Status: accepted (2026-12-29)

## Context

If the composer already had a typed follow-up, later hands-free speech during restore was discarded. The typed draft stayed. Nothing said the spoken words were not kept.

## Decision

When restore speech arrives and the composer already has text, the typed draft stays and the status line says the spoken words were not kept.

## Consequences

- A listener can see that the spoken sentence was not added to the typed follow-up.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
