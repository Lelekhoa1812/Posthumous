# ADR 0044: Escape closes the citation sheet before it stops a turn

Status: accepted (2026-12-28)

## Context

Escape stopped a waiting turn from a window listener. The citation sheet is a modal dialog, and Escape is the usual way to close it. With the sheet open, Escape cancelled the waiting question instead of closing the sheet.

## Decision

While a citation sheet is open, Escape does not stop the waiting turn. The dialog keeps Escape for closing itself. With no sheet open, Escape still stops a waiting turn.

## Consequences

- Production is not deployed while the live site returns HTTP 402.
- This is a talk-room change. It does not alter the answer pipeline.
