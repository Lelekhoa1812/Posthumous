# ADR 0077: A verified fact dropped only for length asks for one repair

Status: accepted (2026-12-28)

## Context

The verifier kept earlier verified sentences and dropped a later verified fact when the spoken word budget of 70 was full. That drop did not set `needsRepair`, so the planner never got a chance to shorten the earlier sentences and keep the later fact. `TOO_MANY` still does not ask for repair: four spoken sentences is already the cap.

## Decision

If at least one sentence was kept and a later verified fact was dropped only for `TOO_LONG`, `needsRepair` is true. The existing one-repair path may then shorten the plan. Citation, crisis, credential, persona, current-belief, fail-closed, empty `states`, and `unverified_order` gates are unchanged.

## Consequences

- A compound question can keep a third verified fact after one shortening repair.
- Production is not deployed while the live site returns HTTP 402.
- A side-by-side VI eval against live `433e387` is still required before deploy.
