# ADR 0181: A second ask waits until hold-to-talk transcription finishes

Status: accepted (2026-12-29)

## Context

Hold-to-talk transcription uses a separate fetch from hands-free transcription. After release, a typed question, chip, retry, Ask again, or a new hold could still start while the released words were being read. The later transcript could then fill the composer or leave a check-words sentence after an answer was already on screen.

## Decision

While hold-to-talk is transcribing, a typed question, chip, retry, Ask again, and a new hold wait, the same lock used while hands-free is transcribing. If a hold transcript still arrives while a question is waiting or the room is recording, the waiting work stays and the status line names whether the spoken words were kept.

## Consequences

- A listener cannot start a second question while hold-to-talk is still reading the released words.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
