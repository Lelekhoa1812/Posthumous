# ADR 0029: A stop is confirmed only when the server says cancelled

Status: accepted (2026-12-28)

## Context

ADR 0023 treated any successful `POST /cancel` as a confirmed stop. The cancel route returns HTTP 200 with `status` of `cancelled`, `cancelling`, or `not_processing`. `cancelling` means the server tried and did not finish. `not_processing` means that question was no longer running, so it may already have committed. Calling either of those a confirmed stop told the listener the question was stopped when it may still finish or already have an answer.

## Decision

The talk room reads the cancel response body. A stop is confirmed only when the response is ok and `status` is `cancelled`. Any other status, a missing body, or a failed request uses the unconfirmed wording from ADR 0023, and the exchange is marked unconfirmed rather than stopped.

## Consequences

- Stop still aborts the browser request immediately.
- Ask again remains available after an unconfirmed stop.
- Production is not deployed while the live site returns HTTP 402.
