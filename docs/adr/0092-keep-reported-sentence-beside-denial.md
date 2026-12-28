# ADR 0092: Keep the sentence that reports what someone wrote beside a denial

Status: accepted (2026-12-28)

## Context

When a unit said the person did not mean a phrase, the verifier treated any nearby sentence that shared two content words with that denial as the denied reading. The gold sentence "The department wrote that the roof is almost new." was rejected even though the question asked what the department wrote. Pair56 snapshot `3c79d06` then kept only the denial and marked ct-04 PARTIAL.

## Decision

An exact quote of a non-denial sentence in the same unit is kept. A literal reading such as "The roof is new." is still rejected as `DENIED_IN_SOURCE`. Citation, crisis, credential, persona, current-belief, fail-closed relevance, empty `states`, and `unverified_order` are unchanged.

## Consequences

- A question about what someone else wrote can keep that cited report beside the denial.
- Production is not deployed while the live site returns HTTP 402. Pair56 measures `3c79d06`, which does not include this check. A later side-by-side VI run against live `433e387` is still required before deploy.
