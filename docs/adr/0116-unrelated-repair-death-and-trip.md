# ADR 0116: Name the death date and the trip date on an unrelated repair

Status: accepted (2026-12-29)

## Context

T166 put the death-and-trip rule on the abstain recheck. T170 put the same rule on the first planner prompt. An unrelated-quote repair still named letter, birth, meal, and home rules, and did not name the death date or the trip date. If a planner quoted the wrong story for `Mẹ mất trước hay sau chuyến về Huế năm 2006?`, that repair had no instruction to copy both dated sentences.

## Decision

The `RELEVANCE_UNRELATED` repair hint now says: if the question asks whether a death came before or after a trip, copy the sentence that dates the death and the sentence that dates the trip. The first planner prompt and the abstain recheck already use that rule. Planner prompt version stays `"36"` because the first-prompt text is unchanged. Citation, crisis, credential, persona, current-belief, fail-closed relevance, empty `states`, and `unverified_order` are unchanged. The server still checks the order from the dates.

## Consequences

- An unrelated repair can copy both dated sentences for a death-versus-trip question.
- Production is not deployed while the live site returns HTTP 402. Pair58 measures `0a59b2e`, which does not include this hint. A later side-by-side VI run against live `433e387` is still required before deploy.
