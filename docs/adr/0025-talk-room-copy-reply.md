# ADR 0025: An answered reply can be copied

Status: accepted (2026-12-28)

## Context

The Listening room already lets a listener hear a reply again and save the whole conversation. A finished reply had no Copy action, so taking one answer elsewhere meant selecting the words by hand.

## Decision

An answered reply that is not a crisis reply shows Copy reply. The clipboard receives the visible line texts, joined by a blank line. Crisis wording is never offered. If the clipboard write fails, the room says so and the words stay on screen.

## Consequences

- Copy stays in the browser. Nothing is uploaded, and the copied text is not logged.
- Save this conversation remains the way to keep the whole visit.
- Production is not deployed while the live site returns HTTP 402.
