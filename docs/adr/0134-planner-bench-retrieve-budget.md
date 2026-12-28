# ADR 0134: Pass the eval retrieve deadline into the planner-models bench

Status: accepted (2026-12-29)

## Context

A live eval turn and the diagnostic retrieve fallback pass the eval retrieve allowance so a two-part hop can run off-region (T181). The planner-models bench retrieved with the default 1,500 ms hop budget, so a bench pack could miss a hop that the eval turn would take.

## Decision

The planner-models bench retrieves with the same eval retrieve allowance as a product-mode eval turn.

## Consequences

- A planner-models pack can hop on the eval retrieve allowance.
- This does not change production answers. Production is not deployed while the live site returns HTTP 402.
