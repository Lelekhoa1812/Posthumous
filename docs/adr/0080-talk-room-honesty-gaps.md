# ADR 0080: Talk room live regions, dock, restore, offline, rephrase, and citation story

Status: accepted (2026-12-28)

## Context

The Listening room still had honesty gaps after earlier talk-room work. Several live regions mounted only with their text. Stop and the composer sat in normal page flow. A voice-off reload could announce restored history as new lines. Opening, thinking, and listening could stay silent while offline, and a new ask or hold-to-talk could still start. After an abstain or a partial answer there was no clear way to ask differently while keeping the previous question visible. The citation sheet could not open more of the cited story.

## Decision

Hands-free, break offer, silence nudge, and feedback thanks stay mounted and update their text. Stop and the composer stay in a dock so they remain reachable without scrolling the transcript away. The transcript stays `aria-live="off"` until restore has painted, and stays off while the memorial voice is on. While the browser is offline, the room says so during opening, thinking, listening, and idle, and it does not start a new ask or hold-to-talk. After `ABSTAIN` or `PARTIAL`, Ask differently keeps the previous question visible and puts it in the composer. When a citation carries a story id, the sheet can open more of that story through the existing talk source route. The cited span stays marked in that longer text when those words appear once.

## Consequences

- A screen reader is not asked to discover a live region that appeared only with its first sentence.
- A listener can stop or ask without losing the transcript scroll position.
- Restored history is not announced as a new addition.
- Offline is said in the busy states, and a new question is not started.
- An abstain or partial answer has a rephrase path that keeps the earlier question on screen.
- A listener can open more of a cited story from the sheet when a story id is available, and the cited span stays marked when it appears once.
- Production is not deployed while the live site returns HTTP 402.
