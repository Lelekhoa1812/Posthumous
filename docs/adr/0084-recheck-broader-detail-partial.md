# ADR 0084: An abstain recheck may keep a broader related fact as PARTIAL

Status: accepted (2026-12-28)

## Context

The planner is already told that a question for a specific detail is PARTIAL when the best sentence gives only something broader. After an abstain, the second look still said to copy one sentence that states the answer, or abstain again. A question for a class or grade could then abstain even when the pack held the broader school sentence.

## Decision

Planner prompt v21 keeps the same PARTIAL rule on the abstain recheck: if the question asks for a specific detail and a unit gives only a broader related fact, copy that broader sentence and set PARTIAL. Citation, crisis, credential, persona, current-belief, fail-closed relevance, empty `states`, and `unverified_order` are unchanged.

## Consequences

- A specific-detail question can keep the broader cited fact instead of abstaining after the second look.
- Production is not deployed while the live site returns HTTP 402. A side-by-side VI run against live `433e387` is still required before deploy.
