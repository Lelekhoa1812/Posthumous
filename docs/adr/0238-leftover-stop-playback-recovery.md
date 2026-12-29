# ADR 0238: A leftover stop does not hide playback recovery notes

Status: accepted (2026-12-29)

## Context

Hear again and a spoken repair can start answer playback after a leftover stop. If autoplay is blocked, the voice fails, or the daily voice quota is reached, the room writes that recovery sentence and can show Play reply. The leftover-stop current-note list did not include those sentences, so the status line still said the question was stopped.

## Decision

While a leftover stop is showing, a voice-failed, voice-quota, or autoplay recovery note stays on the status line. Ask again and Ask differently wait while that note is the current sentence. A network drop or unknown outcome still stays, because that error is still the needed sentence.

## Consequences

- The listener sees why playback did not start, including when Play reply is offered.
- This does not change answers. Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
