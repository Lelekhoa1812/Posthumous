# ADR 0194: A leftover stop does not hide the next current sentence

Status: accepted (2026-12-29)

## Context

After a stopped question, the room kept `turn_cancelled`. A later hold-to-talk transcript, microphone failure, original-recording failure, or unconfirmed goodbye could then sit behind “You stopped that question.” Ask again for that stopped question also stayed on screen.

## Decision

Starting hold-to-talk, an original recording, or goodbye clears a leftover stop. The next current listener-action sentence stays on the status line over a leftover stop.

## Consequences

- The listener hears the current sentence after a new hold, original recording, or goodbye.
- Ask again for the earlier stop leaves the screen once that new action starts.
- A network drop or unknown outcome stays, because that error is still the needed sentence.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
