# ADR 0196: Hold-mute indicator colour is paused, not listening

Status: accepted (2026-12-29)

## Context

While hold-to-talk used the microphone, the hands-free indicator said it was paused. The indicator colour could still stay on the listening gold, because `data-state` stayed `"listening"`.

## Decision

While hold-to-talk has muted hands-free, the indicator `data-state` is `"paused"`. The listening colour returns after hold-to-talk unmutes.

## Consequences

- The spoken sentence and the indicator colour both say hands-free is paused during hold-to-talk.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
