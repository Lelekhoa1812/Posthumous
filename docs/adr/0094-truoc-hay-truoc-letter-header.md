# ADR 0094: Treat “A trước hay B … trước” as an order question and copy a dated letter header

Status: accepted (2026-12-28)

## Context

The planner already copies one dated sentence for each event when a question says `trước hay sau`. Pair56 t-02 asks `Mai Linh đến Melbourne trước hay bức thư ngày 18 tháng 2 năm 1979 được viết trước?` That form was not named. The letter’s writing date is only in the header `Footscray, 18 February 1979`, and the planner was told to copy a sentence.

## Decision

Planner prompt v27 treats `A trước hay B … trước` as the same kind of order question and copies a dated letter header when that is the only writing date. The abstain recheck uses the same rule. `ordersEvents` recognises that form so a later single-line rewrite does not replace the two dated lines. Citation, crisis, credential, persona, current-belief, fail-closed relevance, empty `states`, and `unverified_order` are unchanged.

## Consequences

- An order question in the `trước hay … trước` form can keep both dated gold lines, including a letter header.
- Production is not deployed while the live site returns HTTP 402. Pair56 measures `3c79d06`, which does not include this prompt. A later side-by-side VI run against live `433e387` is still required before deploy.
