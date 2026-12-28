# ADR 0083: A yes-or-no before question copies one dated sentence for each event

Status: accepted (2026-12-28)

## Context

The planner already copies two dated sentences when a question asks which event came first. A yes-or-no question about whether one event came before another still abstained after the second look, even when both dated gold sentences were in the pack. The abstain recheck told the model to copy one sentence that states the answer, and no single sentence said "before".

## Decision

Planner prompt v20 treats a yes-or-no before question as the same kind of two-date question. The planner copies one dated sentence for each event and does not abstain only because no sentence itself says before or after. The abstain recheck uses the same rule. `unverified_order` still refuses an order the copied dates cannot check. Citation, crisis, credential, persona, current-belief, fail-closed relevance, and empty `states` are unchanged.

## Consequences

- A before/after question can keep both dated facts so the order check can run.
- Production is not deployed while the live site returns HTTP 402. A side-by-side VI run against live `433e387` is still required before deploy.
