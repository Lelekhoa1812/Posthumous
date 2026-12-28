# ADR 0207: Ask again waits while an original recording is opening

Status: accepted (2026-12-29)

## Context

After a network drop, Ask again stayed on screen while an original recording was opening. The listener could resend the dropped question during that wait.

## Decision

Ask again stays hidden while an original recording is opening.

## Consequences

- The listener is not invited to resend a dropped question while an original recording is still opening.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
