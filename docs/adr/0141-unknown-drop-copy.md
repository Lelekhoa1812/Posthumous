# ADR 0141: Keep copy, quote, and save for verified lines after an unknown drop

Status: accepted (2026-12-29)

## Context

Copy, Quote, and Save stayed open for a network drop that already showed verified lines. T185 renamed an accepted drop to `turn_unknown` and did not extend that helper. If restore then missed, those lines stayed on screen without those actions.

## Decision

`turn_unknown` opens Copy, Quote, and Save when verified lines are already on the exchange. Crisis wording stays closed.

## Consequences

- An unknown drop with lines already shown keeps the same actions as a network drop with lines.
- Production is not deployed while the live site returns HTTP 402.
