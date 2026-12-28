# ADR 0128: An accepted stream drop is an unknown outcome

Status: accepted (2026-12-29)

## Context

If the talk-room stream dropped, the room always labelled the failure as a network drop. After the server has already accepted the question, the turn may still have finished. Calling that a network failure hides the unknown outcome. ADR 0122 already made the unknown-outcome copy say the room is not sure the question finished.

## Decision

A drop before accept stays `network`. A drop after accept is `turn_unknown`. Ask again still uses a new request id. Citation, crisis, credential, persona, and current-belief gates are unchanged.

## Consequences

- After an accepted drop, the listener sees the unknown-outcome copy instead of the network-drop copy.
- This is talk-room honesty work and does not need a side-by-side VI eval. Production is not deployed while the live site returns HTTP 402.
