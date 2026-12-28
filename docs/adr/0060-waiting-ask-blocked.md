# ADR 0060: Enter and suggestions do not stop a waiting question

Status: accepted (2026-12-28)

## Context

While the room was waiting, Send was replaced by Stop. Enter still submitted the composer, and suggestion chips still called `ask()`. That aborted the waiting turn and marked it Stopped, even though the visible controls said the room could only be stopped.

## Decision

A new typed question, a suggestion chip, or a visit-memory ask is ignored while `phase` is `thinking`. Stop and Escape remain the waiting-state actions. Voice barge-in still uses its own path.

## Consequences

- The waiting controls and the keyboard now agree: a wait is stopped only by Stop or Escape.
- This is talk-room honesty work and does not need a side-by-side VI eval. Production is not deployed while the live site returns HTTP 402.
