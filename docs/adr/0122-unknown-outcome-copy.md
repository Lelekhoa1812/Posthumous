# ADR 0122: Unknown-outcome copy does not promise a skipped second ask

Status: accepted (2026-12-29)

## Context

After `turn_unknown`, the room offers Ask again with a new request id (ADR 0062). The English and Vietnamese copy still said the question would not be asked twice. A new id does not guarantee that if the first turn already committed.

## Decision

The unknown-outcome copy says the room is not sure the question finished, and that the listener can ask again. It does not promise that the question will not be asked twice. Ask again still uses a new request id. Citation, crisis, credential, persona, and current-belief gates are unchanged.

## Consequences

- The recovery copy matches the new-id Ask again path.
- This is talk-room honesty work and does not need a side-by-side VI eval. Production is not deployed while the live site returns HTTP 402.
