# ADR 0082: A meal roster may answer a question about who was there

Status: accepted (2026-12-28)

## Context

Planner prompt v18 told the model to leave out a list or roster that mentions the asked person among others whenever the first sentence already named that person. That stopped a roster from being added as unused background. It also stopped the roster from answering a two-part question whose first part asked whether that person was at the meal. In the pair55 candidate run, both gold spans for that question were already in the pack, and the planner still copied only the other fact.

## Decision

Planner prompt v19 keeps the roster out when an earlier sentence already answers that same part of the question. It copies the roster when the question asks who was at that meal, or whether that person was there, and no earlier sentence answers that part. Citation, crisis, credential, persona, current-belief, fail-closed relevance, empty `states`, and `unverified_order` are unchanged.

## Consequences

- A two-part question about a meal and another fact can copy the roster that answers the meal part.
- Production is not deployed while the live site returns HTTP 402. A side-by-side VI run against live `433e387` is still required before deploy.
