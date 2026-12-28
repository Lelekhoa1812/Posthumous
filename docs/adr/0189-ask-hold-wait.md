# ADR 0189: A question does not start while hold-to-talk still has the microphone

Status: accepted (2026-12-29)

## Context

Typed, chip, retry, Ask again, and Send already waited while hold-to-talk opened the microphone or read the released words. `ask()` itself did not. A path that reached `ask()` during those waits could still start a question.

Hands-free transcription still calls `ask()` while hands-free is reading the spoken words, so that wait stays outside this lock.

## Decision

`ask()` waits while hold-to-talk is opening the microphone or reading the released words.

## Consequences

- A question cannot start through `ask()` during those hold-to-talk waits.
- A finished hands-free transcript can still send the spoken question.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
