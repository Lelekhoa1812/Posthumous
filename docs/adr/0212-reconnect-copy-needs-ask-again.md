# ADR 0212: Reconnect copy invites Ask again only while that control is offered

Status: accepted (2026-12-29)

## Context

After a network drop, a returned connection replaced the status sentence with “The connection is back. Ask that again.” Ask again could already be hidden while waiting composer words remained. The reconnect sentence then named an action the dock was not offering.

## Decision

The reconnect sentence is shown only while Ask again is actually offered. If Ask again is hidden, the drop stays the needed sentence.

## Consequences

- The status line does not invite Ask again while that control is hidden.
- A network drop can still stay on the status line over check-words (ADR 0198).
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
