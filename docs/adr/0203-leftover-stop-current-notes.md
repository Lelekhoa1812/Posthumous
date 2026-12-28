# ADR 0203: A leftover stop does not hide hands-free failure or other current notes

Status: accepted (2026-12-29)

## Context

A leftover stop still hid a later hands-free failure, missed speech, copy confirmation, quote keep-draft, or Ask differently keep-draft. Those sentences are the next needed action.

## Decision

While a leftover stop is showing, those current listener-action notes stay on the status line. A network drop or unknown outcome still stays, because that error is still the needed sentence.

## Consequences

- The listener sees why hands-free turned off, that speech was missed, or that a copy or quote action finished.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
