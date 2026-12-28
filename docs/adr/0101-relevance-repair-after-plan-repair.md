# ADR 0101: A wrong-story plan may still be repaired once after an earlier plan repair

Status: accepted (2026-12-28)

## Context

A verification or entailment repair set `usedPlanRepair`, which blocked the later relevance repair. If that repaired plan quoted the wrong story and the judge marked every quote unrelated, the turn abstained even when another unit in the pack answered the question. Pair57 item mh-08 did this: gold was in the pack, the judged line was another person's birth sentence, and no `RELEVANCE_UNRELATED` re-plan ran.

The abstain recheck already allowed that later re-plan (ADR 0067). Both repairs used ledger step 7. Production replays a finished step, so a second call at step 7 would return the earlier plan instead of asking again. The unit-test ledger had been re-running the step, which hid that collision.

## Decision

A verification or entailment repair does not consume the relevance repair. If every quote from that plan is judged unrelated and another unit exists, one targeted `RELEVANCE_UNRELATED` re-plan may still run, through the same verification, entailment, and relevance checks. That later re-plan uses ledger step 11, and its entailment check uses step 12 when step 8 already ran. A tag-question stance repair still does not run after a verification or entailment repair. Citation, safety, fail-closed relevance, empty `states`, and `unverified_order` are unchanged.

## Consequences

- A repaired plan that picked the wrong story can still be repaired once.
- A turn may make one extra plan call after a verification or entailment repair.
- Production is not deployed while the live site returns HTTP 402. A side-by-side VI run against live `433e387` is still required before deploy.
