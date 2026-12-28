# ADR 0198: A network drop stays visible over a check-words note

Status: accepted (2026-12-29)

## Context

A leftover stop should not hide “Check the words, then send.” A current network drop is still the needed sentence. Showing check-words over every leftover issue would hide that drop.

## Decision

Check-words, microphone failure, original-recording failure, and unconfirmed goodbye cover a leftover stop. A network drop or unknown outcome stays on the status line.

## Consequences

- The listener still sees a current drop error after a hold transcript.
- A leftover stop still yields to the next current listener-action sentence.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
