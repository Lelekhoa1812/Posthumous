# ADR 0059: An extra unknown line does not drop a passing narrator

Status: accepted (2026-12-28)

## Context

When the quotes already answered every part of the question (`gap` is false), a narrator that still wrote an `unknown` line caused the whole draft to be rejected (`unknown_without_gap`). The sentences had already been written to answer the question, so the listener fell back to framed quotes.

## Decision

`composeAnswer` drops `unknown` when `gap` is false, then runs the same sentence checks and entailment reading. A gap line is still checked when `gap` is true, including invented words. Citation, safety, fail-closed relevance, empty `states`, and `unverified_order` are unchanged.

## Consequences

- A narrator that answers the question is kept even if it also wrote an unused "not found" line.
- Production is not deployed while the live site returns HTTP 402. A side-by-side VI run against live `433e387` is still required before deploy.
