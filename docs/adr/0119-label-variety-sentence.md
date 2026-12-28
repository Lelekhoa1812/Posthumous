# ADR 0119: Copy the sentence that says what a label says

Status: accepted (2026-12-29)

## Context

`Cay chanh tren nhan ghi giong gi?` asks which variety is written on the lemon-tree label. Live `433e387` and pair57 copied `The label says Eureka.` Pair58 snapshot `0a59b2e` had that gold sentence in the pack, quoted recipe-card lines instead, the judge marked those quotes unrelated, and the relevance repair returned no plan.

## Decision

Planner prompt v38: if the question asks what a label says, or which variety is written on it, copy the sentence that says what that label says. The abstain recheck and the `RELEVANCE_UNRELATED` repair use the same rule. Citation, crisis, credential, persona, current-belief, fail-closed relevance, empty `states`, and `unverified_order` are unchanged. An unrelated verdict still drops that quote.

## Consequences

- A label or variety question can copy the sentence that names what the label says, instead of a nearby recipe or garden line.
- Production is not deployed while the live site returns HTTP 402. Pair58 measures `0a59b2e`, which does not include this prompt. A later side-by-side VI run against live `433e387` is still required before deploy.
