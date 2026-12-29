# ADR 0241: Tapping Play reply keeps a remaining wait-exit sentence

Status: accepted (2026-12-29)

## Context

T326 and T327 stripped a concatenated autoplay recovery sentence when Play reply was withdrawn by stopping AI playback or starting a later answer. Tapping Play reply still blanked the status line unless goodbye or original-clip opening was waiting. After original-clip fail or an unconfirmed goodbye, that tap dropped the still-needed fail sentence along with the autoplay recovery sentence.

## Decision

Tapping Play reply still names goodbye waiting or original-clip opening when those waits are active. Otherwise it removes only the autoplay recovery sentence and keeps the remaining wait-exit sentence.

## Consequences

- The listener still sees that the original recording could not play, or that goodbye was not confirmed, after choosing to hear the blocked reply.
- This does not change answers. Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
