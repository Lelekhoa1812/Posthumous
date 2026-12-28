# ADR 0176: Hands-free transcription is not announced as memorial thinking

Status: accepted (2026-12-29)

## Context

After a finished hands-free utterance, the room transcribes the words before a question is sent. During that window the hands-free indicator used the memorial thinking sentence. The memorial had not started thinking, and the question had not been asked.

## Decision

While hands-free is transcribing and no question is already waiting, the indicator names transcription. The thinking or restore sentence stays when a question is already in flight.

## Consequences

- A listener is not told the memorial is thinking about their stories before the question is sent.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
