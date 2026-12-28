# ADR 0028: A quoted reply tells the listener when it was cut

Status: accepted (2026-12-28)

## Context

Quote reply (ADR 0026) put an answered reply into the composer and silently cut it to 500 characters. The listener could send a truncated quote as the next question without being told, and the draft had no blank line for the follow-up.

## Decision

A short quote is followed by a blank line so the listener can type the follow-up. A quote that does not fit the 500-character composer is cut to that limit, and the talk room says the quote was cut and that Copy reply still has the full words. Crisis wording is still never quoted.

## Consequences

- The composer draft is no longer a silent truncation.
- Copy reply remains the way to take the full reply elsewhere.
- Production is not deployed while the live site returns HTTP 402.
