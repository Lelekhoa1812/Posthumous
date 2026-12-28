# ADR 0200: Ask again waits while spoken words are still being read

Status: accepted (2026-12-29)

## Context

Ask again stayed on screen after a stopped question even while hands-free or hold-to-talk was still reading spoken words. The control was disabled, but it still invited a resend of the stopped question.

## Decision

Ask again stays hidden while hands-free is reading words, hold-to-talk is opening the microphone, or hold-to-talk is reading the released words.

## Consequences

- The listener is not invited to resend a stopped question while new spoken words are still being read.
- Ask again returns after that wait if the earlier stop is still the current issue.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
