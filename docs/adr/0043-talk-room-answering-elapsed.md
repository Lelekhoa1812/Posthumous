# ADR 0043: Elapsed seconds stay visible while answering

Status: accepted (2026-12-28)

## Context

Thinking showed elapsed seconds beside the thinking sentence. After the first verified line arrived, the status line changed to answering and the elapsed seconds disappeared, even though the wait was still running.

## Decision

Elapsed seconds stay visible beside both the thinking sentence and the answering sentence. They remain `aria-hidden`, so the live region still announces the wait sentence once.

## Consequences

- Production is not deployed while the live site returns HTTP 402.
- This is a talk-room change. It does not alter the answer pipeline.
