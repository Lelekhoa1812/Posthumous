# ADR 0114: Treat earlier-or-later as an order question

Status: accepted (2026-12-29)

## Context

`Cây chanh được trồng sớm hơn hay muộn hơn chuyến về Huế năm 2006?` is an order question. Live `433e387` and pair57 answered it by copying the lemon-tree date and the Huế date. Pair58 snapshot `0a59b2e` planner-abstained with gold 2/2, after both the first plan and the abstain recheck. The planner prompt named before-or-after and `trước hay sau`, and did not name `sớm hơn hay muộn hơn`. `ordersEvents` also missed that wording, so a presupposition check could still treat the question as assuming an event.

## Decision

`ordersEvents` matches `sớm hơn hay muộn hơn` and `earlier or later`. Planner prompt v35 treats an earlier-or-later question as the same kind of question as before-or-after: copy one dated sentence for each event. The abstain recheck uses the same rule. Citation, crisis, credential, persona, current-belief, fail-closed relevance, empty `states`, and `unverified_order` are unchanged. The server still checks the order from the dates.

## Consequences

- An earlier-or-later question can copy both dated sentences, and it is not treated as a presupposed event.
- Production is not deployed while the live site returns HTTP 402. Pair58 measures `0a59b2e`, which does not include this change. A later side-by-side VI run against live `433e387` is still required before deploy.
