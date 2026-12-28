# ADR 0120: Copy the sentence that says which day to water

Status: accepted (2026-12-29)

## Context

`Cay chanh phai tuoi vao ngay nao?` asks which day the lemon tree must be watered. Pair57 copied `Water it on Sundays.` Live `433e387` quoted the planting date and ended PARTIAL. Pair58 snapshot `0a59b2e` had the watering sentence in the pack and planner-abstained after the recheck.

## Decision

Planner prompt v39: if the question asks which day to water a plant, copy the sentence that says which day to water it. The abstain recheck and the `RELEVANCE_UNRELATED` repair use the same rule. Citation, crisis, credential, persona, current-belief, fail-closed relevance, empty `states`, and `unverified_order` are unchanged.

## Consequences

- A watering-day question can copy the sentence that names the watering day, instead of abstaining or quoting only the planting date.
- Production is not deployed while the live site returns HTTP 402. Pair58 measures `0a59b2e`, which does not include this prompt. A later side-by-side VI run against live `433e387` is still required before deploy.
