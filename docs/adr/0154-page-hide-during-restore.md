# ADR 0154: Page hide does not stop playback during a restore lookup

Status: accepted (2026-12-29)

## Context

Page hide always stopped the voice, then asked Stop to cancel a thinking turn. During restore, Stop waited, but the voice had already been cut. A later restore hit then merged into playback that had already stopped.

## Decision

While a restore lookup is in flight, page hide does not stop playback. Metrics still flush. Stop still waits for the lookup.

## Consequences

- A returning listener can still hear a kept spoken line after a brief tab hide during restore.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
