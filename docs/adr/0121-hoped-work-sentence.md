# ADR 0121: Copy the sentence that says what work someone hoped to do

Status: accepted (2026-12-29)

## Context

`Me mong duoc lam nghe gi khi moi den Melbourne?` asks what work the person hoped to do when she first arrived in Melbourne. The answering sentence is `I hope to teach children again when a school will have me.` Pair57 quoted the arrival date, the judge marked it unrelated, and the repair returned no plan. Pair58 snapshot `0a59b2e` quoted only `I arrived in Melbourne on 14 February 1979.` Live `433e387` failed closed on a judge deadline.

## Decision

Planner prompt v40: if the question asks what work someone hoped to do, copy the sentence that says what they hoped to do. Do not copy only the arrival date unless the question asks when they arrived. The abstain recheck and the `RELEVANCE_UNRELATED` repair use the same rule. Citation, crisis, credential, persona, current-belief, fail-closed relevance, empty `states`, and `unverified_order` are unchanged.

## Consequences

- A hoped-work question can copy the hope sentence instead of only the arrival date.
- Production is not deployed while the live site returns HTTP 402. Pair58 measures `0a59b2e`, which does not include this prompt. A later side-by-side VI run against live `433e387` is still required before deploy.
