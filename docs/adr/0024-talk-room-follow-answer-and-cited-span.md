# ADR 0024: Talk room follows the transcript only at the end, and marks the cited span

Status: accepted (2026-12-28)

## Context

Three Listening-room gaps remained after ADR 0023:

1. New lines always scrolled the page to the end, even when the listener had scrolled up to re-read.
2. Thinking and answering shared one status line, so a reply that had started to appear still said it was thinking.
3. The citation sheet showed a window of the story, not the cited span itself.

## Decision

1. The room follows new transcript lines only when the reader is already within 80 px of the end. Asking a new question turns following back on.
2. Once the first verified line of the waiting reply is on screen, the status line says the room is answering from their stories.
3. `GET` source detail may include `cited`, the collapsed cited span. The sheet marks that span inside the window with `<mark>`. If `cited` is missing or not found, the window is shown as before.

## Consequences

- Citation text is still rendered as text. The mark wraps a slice of that text; raw HTML is not injected.
- The source-detail contract gains an optional field. Older sheets without `cited` still render.
- Production is not deployed while `https://posthumous-brown.vercel.app` and `https://posthumous-liam-4657.vercel.app` return HTTP 402.
