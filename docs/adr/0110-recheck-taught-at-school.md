# ADR 0110: Recheck a teaching sentence when the class is not stated

Status: accepted (2026-12-28)

## Context

`Mai Linh dạy lớp mấy ở Wattle Creek?` expects PARTIAL. The cited broader fact is `I taught at Wattle Creek Primary School.` Pair57 snapshot `b9190dd` planner-abstained after recheck, with that gold line in the pack. Live `433e387` also abstained. Pair56 candidate returned PARTIAL but quoted a different letter and stated a start year the question did not ask. The abstain recheck already copies a broader related fact as PARTIAL. This question still abstained.

## Decision

The abstain recheck now names this case: if the question asks which class someone taught and a unit only says they taught at that school, copy that broader sentence and set PARTIAL. The first planner prompt is unchanged. Citation, crisis, credential, persona, current-belief, fail-closed relevance, empty `states`, and `unverified_order` are unchanged. A class number that is not in the stories is still not invented.

## Consequences

- A which-class question that the first plan abstained on can keep the cited teaching sentence as a partial answer.
- Production is not deployed while the live site returns HTTP 402. Pair57 measures `b9190dd`, which does not include this recheck. A later side-by-side VI run against live `433e387` is still required before deploy.
