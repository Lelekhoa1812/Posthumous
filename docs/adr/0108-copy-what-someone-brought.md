# ADR 0108: Copy what someone brought to a meal

Status: accepted (2026-12-28)

## Context

Pair57 snapshot `b9190dd` abstained on `Helen mang gi den bua com Chu nhat?` after the planner quoted Thu Hà's identity line. The relevance judge marked that line unrelated, which is the correct drop. Pair56 candidate copied `I can bring biscuits.` Live `433e387` failed closed on a judge deadline. The planner already copies a meal roster when the question asks who was there. This question asks what Helen brought.

## Decision

Planner prompt v32 copies the sentence that says what that person can bring when the question asks what someone brought to a meal. The abstain recheck and the `RELEVANCE_UNRELATED` repair use the same rule. Citation, crisis, credential, persona, current-belief, fail-closed relevance, empty `states`, and `unverified_order` are unchanged. A judge-`unrelated` line is still dropped.

## Consequences

- A what-did-they-bring question can keep the cited offer instead of quoting another person and then abstaining.
- Production is not deployed while the live site returns HTTP 402. Pair57 measures `b9190dd`, which does not include this prompt. A later side-by-side VI run against live `433e387` is still required before deploy.
