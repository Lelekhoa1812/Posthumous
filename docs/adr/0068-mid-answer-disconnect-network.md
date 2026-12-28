# ADR 0068: A mid-answer disconnect is a network failure

Status: accepted (2026-12-28)

## Context

If the talk-room stream dropped after the server had accepted the question, the room labelled the failure `turn_failed` ("That question did not finish"). A drop before accept was already labelled `network`. The listener could not tell a lost connection from a finished-but-failed turn.

## Decision

`streamDropIssue` returns `network` for a dropped stream whether or not the server had accepted the question. The existing network copy, restored draft, Try again, and online-resume notice then apply. Citation, safety, and answer-pipeline gates are unchanged.

## Consequences

- A lost connection during an answer is named as a connection drop.
- Production is not deployed while the live site returns HTTP 402.
