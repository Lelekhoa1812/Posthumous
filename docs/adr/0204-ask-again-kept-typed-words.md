# ADR 0204: Ask again waits while kept typed words stay after a hold transcript

Status: accepted (2026-12-29)

## Context

After a network drop, the failed question is restored into the composer. A later hold-to-talk transcript keeps those typed words and writes “The typed words stay. The spoken words were not kept.” Ask again hid only while the note was “Check the words, then send.”, so Ask again returned while the kept words were still waiting.

## Decision

Ask again stays hidden while the status note is “Check the words, then send.” or “The typed words stay. The spoken words were not kept.” The drop sentence stays on the status line, as ADR 0198 already required.

## Consequences

- The listener is not invited to resend a dropped question while kept composer words are waiting to be sent.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
