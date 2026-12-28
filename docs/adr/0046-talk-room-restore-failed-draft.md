# ADR 0046: A failed question returns to the empty composer

Status: accepted (2026-12-28)

## Context

The room clears the composer once the server accepts a question. If that turn later fails, the error said the words were still here, but the composer was empty.

## Decision

When a turn fails and the composer is empty, the asked question is put back in the composer. A follow-up the listener already typed is left alone.

## Consequences

- Try again and a manual resend both still have the original words.
- Production is not deployed while the live site returns HTTP 402.
- This is a talk-room change. It does not alter the answer pipeline.
