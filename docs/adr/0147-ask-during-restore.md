# ADR 0147: Do not start a new question during a restore lookup

Status: accepted (2026-12-29)

## Context

After an accepted stream drop, the room looked up a committed reply. Hands-free speech could still start a new question during that lookup. A later restore result was then ignored, and the failure path could still mark the room ready.

## Decision

A new ask waits until the restore lookup finishes. After the lookup, the room writes failure UI only if that turn is still current.

## Consequences

- A committed reply found by the lookup is not superseded by speech that arrived during the wait.
- Stop still does not cancel the lookup.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
