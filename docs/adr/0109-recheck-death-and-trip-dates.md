# ADR 0109: Recheck the death date and the trip date

Status: accepted (2026-12-28)

## Context

`Mẹ mất trước hay sau chuyến về Huế năm 2006?` abstained at the planner on live `433e387`, pair56, and pair57 snapshot `b9190dd`. Gold in the pack is `Mẹ mất năm 1998.` and `Tháng 7 năm 2006 tôi về Huế.` The planner and the abstain recheck already copy one dated sentence for each event on a before-or-after question. Pair57 still abstained after that recheck.

## Decision

The abstain recheck now names this pair: if the question asks whether a death came before or after a trip, copy the sentence that dates the death and the sentence that dates the trip. The first planner prompt is unchanged. Citation, crisis, credential, persona, current-belief, fail-closed relevance, empty `states`, and `unverified_order` are unchanged. The server still checks the order from the dates.

## Consequences

- A death-versus-trip question that the first plan abstained on gets one more reading that names both dated sentences.
- Production is not deployed while the live site returns HTTP 402. Pair57 measures `b9190dd`, which does not include this recheck. A later side-by-side VI run against live `433e387` is still required before deploy.
