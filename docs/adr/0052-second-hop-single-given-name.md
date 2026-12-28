# ADR 0052: A second hop may search a single given name

Status: accepted (2026-12-28)

## Context

A two-part question hops with names the first pack mentioned and the question did not. Name extraction kept only multi-word capitalised names, so a card that said only "Hà" never started a hop for that person's birth. Vietnamese records often name a person by one given name.

## Decision

`namesIn` still prefers multi-word names, then keeps a single capitalised token that is not a stop word and is not already part of a multi-word name. Citation, safety, fail-closed relevance, empty `states`, and `unverified_order` are unchanged.

## Consequences

- A two-part question can hop on a single given name such as "Hà".
- Letter openers, weekdays, months, and kin titles stay excluded.
- Production is not deployed while the live site returns HTTP 402. A side-by-side VI run against live `433e387` is still required before deploy.
