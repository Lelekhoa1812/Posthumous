# ADR 0236: Withdrawing Play reply strips a concatenated autoplay recovery sentence

Status: accepted (2026-12-29)

## Context

T324 and T325 cleared the autoplay recovery note when Play reply was withdrawn, but only when that sentence was the whole status line. After original-clip fail or a goodbye wait exit, the autoplay sentence could be joined to another needed status sentence. Turning Hear replies off, or starting a later answer, then hid Play reply while the status line still invited the listener to select it.

## Decision

When AI playback stop or answer playback start withdraws Play reply, the autoplay recovery sentence is removed from the current status note, including when it was appended after another wait-exit sentence. The remaining fail, goodbye, or drop sentence stays.

## Consequences

- The listener is not asked to select Play reply after that control was withdrawn, even when another wait-exit sentence remains.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
