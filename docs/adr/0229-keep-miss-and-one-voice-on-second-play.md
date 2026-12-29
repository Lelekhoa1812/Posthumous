# ADR 0229: Emptying the composer keeps a still-needed miss or failure, and a second Play tap keeps one voice

Status: accepted (2026-12-29)

## Context

T313 kept a miss or failure after emptying a drop-first extras note. Emptying the composer after original-clip fail or unconfirmed goodbye still kept only the wait-outcome sentence, so a following miss or failure disappeared. T312 skipped `stopVoice()` on a second Play tap during opening so recorded extras stayed. That skip also left Hear again playing, so the original clip could start while the AI reply was still speaking.

## Decision

When the composer is emptied, a wait-outcome sentence stays, a following drop sentence is removed, and a still-needed miss or failure sentence stays. A second Play tap during opening stops AI playback and keeps recorded wait extras until that opening ends.

## Consequences

- The listener still sees the miss or failure after clearing typed words, and still hears one voice when the original recording starts.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
