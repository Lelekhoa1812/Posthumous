# ADR 0135: Show a committed answer after an unknown stream drop

Status: accepted (2026-12-29)

## Context

After the server accepted a question, a dropped stream or a clean end with no answer was labelled unknown (ADR 0128, ADR 0131). Ask again then sent the same words with a new request id. If the turn had already been committed, the listener was asked to ask again for a reply that was already stored.

## Decision

When the outcome is unknown, the room reads the committed turns of the open session. If that request is among them, the room shows those committed lines and does not ask again. If it is not, the drop stays unknown and Ask again still uses a new request id.

## Consequences

- A stored reply can appear after the stream is lost, without a second ask.
- An uncommitted drop still asks the listener to ask again.
- This is a talk-room change. It does not alter the answer pipeline. Production is not deployed while the live site returns HTTP 402.
