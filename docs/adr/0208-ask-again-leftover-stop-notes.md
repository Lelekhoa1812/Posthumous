# ADR 0208: Ask again waits while a leftover-stop current note is showing

Status: accepted (2026-12-29)

## Context

A leftover stop could keep Ask again on screen beside a later hands-free failure, missed speech, copy confirmation, quote keep-draft, or Ask differently keep-draft. Those sentences are the next needed action.

## Decision

Ask again stays hidden while a leftover-stop current note is the status sentence. Ask again can return when the leftover stop is again the needed sentence.

## Consequences

- The listener is not invited to retry a stopped question beside a later current note.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
