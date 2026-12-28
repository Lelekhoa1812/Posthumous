# ADR 0088: A before-or-after question copies one dated sentence for each event

Status: accepted (2026-12-28)

## Context

Planner prompt v20 told the model to copy one dated sentence for each event on a yes-or-no before question. A before-or-after question (`trước hay sau`) is the same order check, but pair56 snapshot `3c79d06` still abstained on "Mẹ mất trước hay sau chuyến về Huế năm 2006?" even though both dated gold sentences were in the pack.

## Decision

Planner prompt v25 treats a before-or-after question (`before or after`, `trước hay sau`) as the same kind of question: copy one dated sentence for each event. The abstain recheck uses the same rule. The server still checks the order from the dates. Citation, crisis, credential, persona, current-belief, fail-closed relevance, empty `states`, and `unverified_order` are unchanged.

## Consequences

- A before-or-after question can keep both dated sentences instead of abstaining because no sentence itself says before or after.
- Production is not deployed while the live site returns HTTP 402. Pair56 measures `3c79d06`, which does not include this prompt. A later side-by-side VI run against live `433e387` is still required before deploy.
