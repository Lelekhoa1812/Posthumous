# ADR 0210: Ask again waits while waiting composer words remain

Status: accepted (2026-12-29)

## Context

Ask again hid only while the status note was check-words or kept typed words. A later action could replace that note, or a late kept transcript could write a different sentence, while the waiting words stayed in the composer. Ask again then returned, and the listener could resend a dropped question.

## Decision

A composer-wait flag starts when check-words, kept typed words, or late kept spoken words are written. Ask again stays hidden while that flag is set and the composer still holds words. The wait ends when those words are sent or the composer is emptied.

## Consequences

- The listener is not invited to resend a dropped question while waiting composer words remain, even if a later note replaces the wait sentence.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
