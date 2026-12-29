# ADR 0239: A leftover stop does not hide a complaint or acknowledgement note

Status: accepted (2026-12-29)

## Context

After a leftover stop, a typed or spoken complaint writes “Sorry, I may have misunderstood…”, and an idle acknowledgement writes “I'm here whenever you want to ask more.” Those sentences were already kept while the room was thinking. The leftover-stop current-note list did not include them, so the ready-phase status line still said the question was stopped.

## Decision

While a leftover stop is showing, a misunderstanding or acknowledgement note stays on the status line. Ask again and Ask differently wait while that note is the current sentence. A network drop or unknown outcome still stays, because that error is still the needed sentence.

## Consequences

- The listener sees the complaint invitation or the acknowledgement while that sentence is current.
- This does not change answers. Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
