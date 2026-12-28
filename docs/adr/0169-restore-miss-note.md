# ADR 0169: A missed restore clears restore-speech notes

Status: accepted (2026-12-29)

## Context

Speech during restore can put a kept-speech or dropped-speech note on the status line. If the lookup then missed, the room showed the drop error, but those notes stayed in state. A later idle status could still say the previous answer was being recovered.

## Decision

A missed restore clears those restore-speech notes. A different note the listener still needs, such as a copy confirmation, stays.

## Consequences

- After a missed restore, the status line does not keep claiming recovery.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
