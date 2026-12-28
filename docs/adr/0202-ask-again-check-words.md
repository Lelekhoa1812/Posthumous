# ADR 0202: Ask again waits while new spoken words are waiting to be sent

Status: accepted (2026-12-29)

## Context

After a network drop, hold-to-talk could put new spoken words in the composer with “Check the words, then send.” Ask again for the dropped question stayed on screen, so the listener could resend the dropped question while the new words were waiting.

## Decision

Ask again stays hidden while the status note is “Check the words, then send.” The drop sentence stays on the status line, as ADR 0198 already required.

## Consequences

- The listener is not invited to resend a dropped question while new spoken words are waiting to be sent.
- After those words are sent or cleared, Ask again can return if the drop is still the current issue.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
