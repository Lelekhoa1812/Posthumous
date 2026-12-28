# ADR 0224: Named goodbye and original-opening waits stay honest

Status: accepted (2026-12-29)

## Context

T283 and T284 kept hands-free spoken words and the named wait sentences. A hold-to-talk transcript, an original-clip start, a hands-free toggle, copy, or quote could still replace those sentences. Spoken words dropped because the composer was occupied were not named after the wait.

## Decision

While goodbye is being confirmed or an original recording is opening, a finished hold transcript stays in the composer and the named wait stays on the status line. An original recording waits until goodbye confirmation finishes. Hands-free toggle, copy, and quote keep the named wait. After the wait, if spoken words were dropped because the composer was occupied, the status line names that drop.

## Consequences

- The listener is not invited to Send while Send is still disabled.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
