# ADR 0240: A leftover stop does not hide a late spoken-drop note

Status: accepted (2026-12-29)

## Context

A hold-to-talk transcript writes “Check the words, then send.” when the composer is empty, and “The typed words stay. The spoken words were not kept.” when typed words are already there. The leftover-stop current-note list already kept the empty-composer sentence. The occupied-composer drop sentence was missing, so a leftover stop that arrived after that drop could hide it.

## Decision

While a leftover stop is showing, a late spoken-drop note stays on the status line. Ask again already waits while that note is showing. A network drop or unknown outcome still stays, because that error is still the needed sentence.

## Consequences

- The listener still sees that typed words stayed and spoken words were not kept.
- This does not change answers. Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
