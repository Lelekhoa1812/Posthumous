# ADR 0195: Goodbye and original-clip waits stay visible while a question is thinking

Status: accepted (2026-12-29)

## Context

A listener could tap Say goodbye or Play original recording while a question was still thinking. The room wrote “Saying goodbye…” or “Opening the original recording…”, but the status line stayed on the thinking sentence until Stop finished. The later failure sentences already showed during thinking.

## Decision

While a question is thinking, the status line shows goodbye waiting and original-clip opening. Elapsed seconds stay visible with those waits.

## Consequences

- The listener sees that goodbye or the original recording has started, even before the waiting question stops.
- A later original-recording failure still shows, as ADR 0173 already required.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
