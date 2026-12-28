# ADR 0047: Hiding the page cancels a waiting turn

Status: accepted (2026-12-28)

## Context

Leaving the Listening room stopped playback and flushed metrics. A turn that was still being answered kept running on the server, including when the page entered the back-forward cache and did not unmount.

## Decision

When the page is hidden and the room is still answering, the room stops that turn the same way Stop does.

## Consequences

- A restored page shows the stopped question, with Ask again.
- Production is not deployed while the live site returns HTTP 402.
- This is a talk-room change. It does not alter the answer pipeline.
