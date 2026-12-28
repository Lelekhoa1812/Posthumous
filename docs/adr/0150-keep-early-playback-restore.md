# ADR 0150: Keep early spoken playback across a restore lookup

Status: accepted (2026-12-29)

## Context

A stream drop stopped playback before the room looked up a committed reply. If the first spoken line had already started, the restore path then refused to play the answer again, so the listener heard the line cut off.

## Decision

When a spoken line has already started, the room leaves that playback running during the restore lookup. A successful restore merges the committed view into the playback already in progress. A missed restore stops the voice. A drop with no line started still plays the restored answer from the beginning.

## Consequences

- A voice-on listener can hear the rest of a committed reply after the stream drops.
- The restored answer is not started again from the first line when that line already started.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
