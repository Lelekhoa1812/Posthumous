# ADR 0042: A copied reply keeps the AI label

Status: accepted (2026-12-28)

## Context

The Listening room shows an AI label on every generated reply. Copy reply put only the line texts on the clipboard, so a pasted answer could travel without that label. ADR 0007 requires the AI label on every playback; a copied text reply should carry the same disclosure.

## Decision

Copy reply prefixes the clipboard text with the same AI label shown in the room, then a blank line, then the visible line texts. Quote reply still copies only the line texts into the composer, because the composer draft stays inside the labelled room. Crisis wording is still never copied.

## Consequences

- The copied text stays in the browser. Nothing is uploaded, and the copied text is not logged.
- Production is not deployed while the live site returns HTTP 402.
- This is a talk-room change. It does not alter the answer pipeline.
