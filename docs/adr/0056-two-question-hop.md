# ADR 0056: Two questions in one turn still hop

Status: accepted (2026-12-28)

## Context

The second retrieval hop ran only when the question joined two parts with "and", "và", or a comma. A listener who asked two questions in one turn, "Who was the card written for? When was that person born?", skipped the hop even when the first pack named someone the questions did not.

## Decision

`isTwoPartQuestion` is also true when the text holds two or more question marks. A single question with one question mark still does not hop on that rule alone. Citation, safety, fail-closed relevance, empty `states`, and `unverified_order` are unchanged.

## Consequences

- Two questions asked together can still retrieve the second fact.
- Production is not deployed while the live site returns HTTP 402. A side-by-side VI run against live `433e387` is still required before deploy.
