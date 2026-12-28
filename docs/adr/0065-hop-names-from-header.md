# ADR 0065: A second hop may read a name from the unit header

Status: accepted (2026-12-28)

## Context

The second retrieval hop took names from the quoted body of the top first-hop units. A card whose body said "The card was written for her" and whose header said "For Thu Hà" hid the name the second hop needed.

## Decision

`hopNames` reads names from both `unit.text` and `unit.contextHeader`. The same filters still apply: names already in the question are dropped, and a name that is the archive's own subject is dropped. Citation, safety, fail-closed relevance, empty `states`, and `unverified_order` are unchanged.

## Consequences

- A two-part question can hop when the person is named in the header rather than the quoted span.
- Production is not deployed while the live site returns HTTP 402. A side-by-side VI run against live `433e387` is still required before deploy.
