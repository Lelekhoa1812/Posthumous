# ADR 0062: Ask again after an unknown outcome uses a new request id

Status: accepted (2026-12-28)

## Context

Try again resent the failed request id. A disconnect or abort cancelled that turn. Replaying a cancelled id returned `turn_unknown`, and another Try again hit the same cancelled id. Ask again was offered only after Stop or a request conflict.

## Decision

After `turn_unknown`, the room offers Ask again with a new request id. Try again is not offered for that outcome. Same-id retry stays for failures the server can still replay.

## Consequences

- The recovery button after an unknown outcome can produce an answer.
- This is talk-room honesty work and does not need a side-by-side VI eval. Production is not deployed while the live site returns HTTP 402.
