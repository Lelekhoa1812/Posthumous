# ADR 0090: Ask for one more plan when the first plan does not come back

Status: accepted (2026-12-28)

## Context

When the planner call returned no plan, the turn immediately said the stories could not be searched. That is a provider failure, deadline, or unreadable reply, not a finding that the stories say nothing. Pair56 snapshot `3c79d06` abstained this way on mh-02 and ct-02 even though the gold sentences were already in the pack.

## Decision

If the first plan is missing and the turn is not cancelled, the turn asks for one more plan with the same planner path and the same plan deadline. The second plan still goes through verification, entailment, relevance, and compose. If the second plan is also missing, the turn still says the stories could not be searched. Citation, crisis, credential, persona, current-belief, fail-closed relevance, empty `states`, and `unverified_order` are unchanged.

## Consequences

- A single missed planner call can still answer from a pack that already holds the gold sentences.
- A cancelled turn does not start the second plan.
- Production is not deployed while the live site returns HTTP 402. Pair56 measures `3c79d06`, which does not include this retry. A later side-by-side VI run against live `433e387` is still required before deploy.
