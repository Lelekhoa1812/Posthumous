# ADR 0187: Hands-free does not say it is listening while hold-to-talk has muted it

Status: accepted (2026-12-29)

## Context

Hold-to-talk mutes hands-free from microphone start until the released words finish transcribing. The hands-free indicator still said “Listening. Talk, then pause when you are done.” The listener could speak, expecting hands-free to hear, while the microphone belonged to hold-to-talk.

## Decision

While hold-to-talk is opening the microphone, recording, or reading the released words, the hands-free indicator says that hands-free is paused.

## Consequences

- The indicator no longer claims hands-free is listening while it is muted for hold-to-talk.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
