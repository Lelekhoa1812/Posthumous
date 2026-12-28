# ADR 0193: The hold button names the microphone wait

Status: accepted (2026-12-29)

## Context

While hold-to-talk opened the microphone, the status line named that wait. The hold button still said “Hold to talk”, which invited another hold during the same wait.

## Decision

While hold-to-talk is opening the microphone, the hold button uses the same microphone-wait sentence as the status line.

## Consequences

- The hold button no longer invites another hold while the microphone is still opening.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
