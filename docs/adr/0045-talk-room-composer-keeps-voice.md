# ADR 0045: Typing a follow-up does not stop the reply

Status: accepted (2026-12-28)

## Context

Typing in the composer stopped the reply that was playing. A listener who wanted to draft a follow-up while hearing the answer lost the voice as soon as they typed a letter. Sending a new question already stops the current voice.

## Decision

Typing in the composer leaves the playing reply alone. Sending a question, Stop, barge-in, and Hear again still stop the current voice.

## Consequences

- Production is not deployed while the live site returns HTTP 402.
- This is a talk-room change. It does not alter the answer pipeline.
