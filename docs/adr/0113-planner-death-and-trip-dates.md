# ADR 0113: Name the death date and the trip date on the first plan

Status: accepted (2026-12-29)

## Context

`Mẹ mất trước hay sau chuyến về Huế năm 2006?` still abstained at the planner on pair58 snapshot `0a59b2e`, with gold 2/2 in the pack. That snapshot includes the T166 recheck rule that names the death date and the trip date. The first planner prompt still only had the general before-or-after rule. Live `433e387`, pair56, and pair57 also abstained on this question.

## Decision

Planner prompt v34 names the same pair on the first plan: if the question asks whether a death came before or after a trip, copy the sentence that dates the death and the sentence that dates the trip. The abstain recheck already uses that rule. Citation, crisis, credential, persona, current-belief, fail-closed relevance, empty `states`, and `unverified_order` are unchanged. The server still checks the order from the dates.

## Consequences

- A death-versus-trip question can copy both dated sentences on the first plan, not only after an abstain.
- Production is not deployed while the live site returns HTTP 402. Pair58 measures `0a59b2e`, which does not include this prompt. A later side-by-side VI run against live `433e387` is still required before deploy.
