# ADR 0058: A semicolon still joins a two-part question

Status: accepted (2026-12-28)

## Context

The second retrieval hop ran when a question joined two parts with "and", "và", or a comma, or asked two questions. A listener who wrote "Who was the card written for; when was that person born?" skipped the hop.

## Decision

`isTwoPartQuestion` is also true when the text holds a semicolon. A single question without a joiner still does not hop on that rule alone. Citation, safety, fail-closed relevance, empty `states`, and `unverified_order` are unchanged.

## Consequences

- A two-part question joined by a semicolon can still retrieve the second fact.
- Production is not deployed while the live site returns HTTP 402. A side-by-side VI run against live `433e387` is still required before deploy.
