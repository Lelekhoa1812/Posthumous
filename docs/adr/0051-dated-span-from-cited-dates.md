# ADR 0051: A year span may be said when both cited dates are already in the sentence

Status: accepted (2026-12-28)

## Context

The narrator check refused every worked-out year span that the quotes did not already spell out. That blocked a natural retelling such as two dated events being more than a year apart, even when both full dates were already in the sentence and in the cited quotes. A span with only one date, or with year-only dates that cannot prove "more than a year", still needs to stay refused.

## Decision

`composeProblems` still flags `derived_span` when the sentence works out a span the quotes do not state, unless the sentence already writes both dated events from those quotes and the claimed year span matches those dates. Citation, safety, fail-closed relevance, empty `states`, and `unverified_order` are unchanged.

## Consequences

- A narrator line may say two fully dated events are more than a year apart when the dates themselves support that.
- A span that omits the second date, or that claims "more than a year" from year-only dates, is still refused.
- Production is not deployed while the live site returns HTTP 402. A side-by-side VI run against live `433e387` is still required before deploy.
