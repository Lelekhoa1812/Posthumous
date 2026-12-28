# ADR 0023: Talk room names thinking time and an unconfirmed stop

Status: accepted (2026-12-28)

## Context

The Listening room already offers Stop while a question is being prepared, and Ask again after a confirmed stop. Three chat-state gaps remained:

1. Thinking showed only "Thinking about their stories…", with no elapsed time, so a long wait looked frozen.
2. A stopped question was marked failed, but the transcript did not say it had been stopped.
3. Stop aborted the browser request and always told the listener the question was stopped, even when `POST /cancel` failed. A closed socket does not prove the server stopped.

Escape did not stop a thinking turn.

## Decision

1. While thinking, the status line keeps the thinking sentence and, after the first second, appends elapsed whole seconds (`12s`).
2. A stopped question shows a visible "Stopped" / "Đã dừng" mark on that exchange.
3. Stop still aborts locally and requests server cancel. If cancel is not confirmed, the room says the question was stopped here and may still be finishing, and still offers Ask again.
4. Escape stops a thinking turn through the same path as the Stop button.

## Consequences

- Citation, safety and consent behaviour are unchanged.
- The room no longer claims a server cancel that did not succeed.
- This is a client-state change. Production is not deployed while the live site returns HTTP 402.
