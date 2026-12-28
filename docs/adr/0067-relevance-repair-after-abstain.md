# ADR 0067: An abstain recheck does not consume the relevance repair

Status: accepted (2026-12-28)

## Context

When the planner abstained, the turn looked once more. That second look set `repairedOnce`, which also blocked the later relevance repair. If the second plan picked the wrong story and the judge marked every quote unrelated, the turn abstained even when another unit in the pack answered the question.

## Decision

The abstain recheck still counts as the one extra plan for verification and entailment. It does not count as the relevance repair. If every quote from that second plan is judged unrelated and another unit exists, one targeted `RELEVANCE_UNRELATED` re-plan may still run, through the same verification, entailment, and relevance checks. A verification or entailment repair still blocks that later re-plan. Citation, safety, fail-closed relevance, empty `states`, and `unverified_order` are unchanged.

## Consequences

- A planner miss that is recovered with the wrong story can still be repaired once.
- A turn may make one extra plan call after an abstain recheck.
- Production is not deployed while the live site returns HTTP 402. A side-by-side VI run against live `433e387` is still required before deploy.
