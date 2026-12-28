# ADR 0213: Ask again waits while hands-free opens the microphone

Status: accepted (2026-12-29)

## Context

The talk room was marked busy while hands-free opened the microphone. Ask again stayed visible and enabled during that start, so the listener could resend an earlier question while the microphone permission prompt or detector start was still in flight.

## Decision

Both Ask again controls stay hidden while hands-free is opening the microphone, the same way they already wait while hold-to-talk is opening the microphone.

## Consequences

- The listener cannot tap Ask again during hands-free microphone start.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
