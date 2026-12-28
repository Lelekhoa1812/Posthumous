# ADR 0165: A restored answer replaces restore-speech notes

Status: accepted (2026-12-29)

## Context

Speech during restore can put a kept-speech or dropped-speech note on the status line. When the restored answer arrived, the ready announcement replaced only an empty or still-working note. The status line could still say the previous answer was being recovered after the recovered lines were already on screen.

## Decision

A successful restore treats those restore-speech notes as replaceable, the same way it replaces the still-working note, and announces that the answer is ready.

## Consequences

- The status line no longer claims recovery after the restored answer is on screen.
- A different note the listener still needs, such as a cut quote, stays.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
