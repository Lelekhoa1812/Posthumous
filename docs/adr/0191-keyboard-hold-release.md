# ADR 0191: Keyboard hold-to-talk can still release while the microphone is opening

Status: accepted (2026-12-29)

## Context

Hold-to-talk waited typed asks while the microphone opened. The same wait also disabled the hold button. A keyboard hold then lost the key release, because a disabled button does not receive `keyup`. Recording could start after the listener had already released Space or Enter.

## Decision

The hold button stays enabled while the microphone is opening. Typed, chip, retry, Ask again, and Send still wait. If the hold button blurs before recording starts, the in-flight hold ends.

## Consequences

- A keyboard hold can release while the microphone is still opening.
- A later microphone grant does not start recording after that release.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
