# ADR 0218: Typed asks wait while hands-free opens the microphone

Status: accepted (2026-12-29)

## Context

Ask again already hid while hands-free opened the microphone. Typed send, chips, retry, and hold-to-talk starts still used a wait lock that ignored that start, so the listener could send a question while the microphone permission prompt or detector start was still in flight.

## Decision

Typed, chip, retry, and hold-to-talk starts wait until hands-free has finished opening the microphone. The hold button stays enabled while hold-to-talk itself is opening the microphone, so a keyboard hold can still release.

## Consequences

- The listener cannot start a typed or hold-to-talk question during hands-free microphone start.
- Keyboard hold-to-talk can still release while its own microphone is opening.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
