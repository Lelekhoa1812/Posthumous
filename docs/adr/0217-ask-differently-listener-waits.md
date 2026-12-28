# ADR 0217: Ask differently waits during the same listener waits as Ask again

Status: accepted (2026-12-29)

## Context

Ask again already hid during transcription, goodbye, waiting composer words, original-clip opening, leftover-stop current notes, and hands-free microphone start. Ask differently still appeared during those waits, so the listener could replace the composer or start a rephrase while spoken words were still being read.

## Decision

Ask differently hides during the same listener waits that already hide Ask again.

## Consequences

- The listener is not offered Ask differently while spoken words, goodbye, waiting composer words, original-clip opening, leftover-stop current notes, or hands-free start are current.
- Ask differently after BLOCK or NEUTRAL remains locked off.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
