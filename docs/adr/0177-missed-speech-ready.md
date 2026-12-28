# ADR 0177: A finished answer replaces a missed-speech note

Status: accepted (2026-12-29)

## Context

A missed-speech note can stay on the status line while a question is waiting. If the waiting answer arrives while that note is still showing, the ready announcement kept any other needed note. The status line could keep the missed-speech sentence after the original answer was already on screen, and it did not announce that the answer was ready.

## Decision

When the waiting answer arrives, a missed-speech note is replaced with the ready sentence. The miss already had a chance to show during the wait.

## Consequences

- Assistive technology hears that the answer is ready after a wait that also missed a later utterance.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
