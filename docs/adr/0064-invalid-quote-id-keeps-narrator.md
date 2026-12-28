# ADR 0064: An invalid quote id does not drop a passing narrator

Status: accepted (2026-12-28)

## Context

The narrator may name one of the person's own quotes to play after the answer. A missing id, or an id that belongs to a contributor, caused `composeAnswer` to reject the whole draft (`bad_quote_id`). The sentences had already passed the fact checks, so the listener fell back to framed quotes.

## Decision

`composeAnswer` clears `quoteId` to null when the id is missing or not `byPerson`, then runs the same sentence checks and entailment reading. A contributor line is not played as hers. Citation, safety, fail-closed relevance, empty `states`, and `unverified_order` are unchanged.

## Consequences

- A narrator that answers the question is kept even if it named a quote that cannot be played.
- Production is not deployed while the live site returns HTTP 402. A side-by-side VI run against live `433e387` is still required before deploy.
