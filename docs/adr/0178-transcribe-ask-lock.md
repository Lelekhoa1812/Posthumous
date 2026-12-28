# ADR 0178: A second ask waits until hands-free transcription finishes

Status: accepted (2026-12-29)

## Context

After a finished hands-free utterance, the room transcribes the words before a question is sent. During that window a typed question, chip, retry, Ask again, or hold-to-talk start could still send a second ask. The spoken transcript could then arrive after the typed question was already waiting, or while the room was recording, and abort that work.

## Decision

While hands-free is transcribing and the room is still ready, a typed question, chip, retry, Ask again, and hold-to-talk start wait. The transcript itself may still send the spoken question. If a late transcript arrives while a question is already waiting or the room is listening, the waiting question stays, spoken words go into an empty composer, and the status line names whether those words were kept.

## Consequences

- A listener cannot start a second question while the previous spoken words are still being read.
- A late transcript does not abort a waiting question or a hold-to-talk recording.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
