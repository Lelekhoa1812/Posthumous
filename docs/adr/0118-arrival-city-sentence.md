# ADR 0118: Copy the sentence that dates an arrival in a named city

Status: accepted (2026-12-29)

## Context

`Me den Melbourne vao ngay nao?` asks when the person arrived in Melbourne. Live `433e387` and pair57 copied `I arrived in Melbourne on 14 February 1979.` Pair58 snapshot `0a59b2e` copied Huế visit lines that say the airport day is not remembered, the judge marked those quotes unrelated, and the relevance repair returned no plan. Gold was in the pack.

## Decision

Planner prompt v37: if the question asks when someone arrived in a named city, copy the sentence that dates that arrival. Do not copy a sentence about a different trip, or a sentence that says the day is not remembered, unless the question asks about that other trip. The abstain recheck and the `RELEVANCE_UNRELATED` repair use the same rule. Citation, crisis, credential, persona, current-belief, fail-closed relevance, empty `states`, and `unverified_order` are unchanged. An unrelated verdict still drops that quote.

## Consequences

- An arrival-date question can copy the dated arrival sentence instead of a different trip.
- Production is not deployed while the live site returns HTTP 402. Pair58 measures `0a59b2e`, which does not include this prompt. A later side-by-side VI run against live `433e387` is still required before deploy.
