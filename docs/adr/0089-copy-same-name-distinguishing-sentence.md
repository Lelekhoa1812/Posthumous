# ADR 0089: Copy the sentence that says which same-named person is meant

Status: accepted (2026-12-28)

## Context

The planner already abstains when a question uses a shared name and the units do not say which person is meant. Pair56 snapshot `3c79d06` still abstained on "Cháu tên Minh, ở Sydney, vậy cháu là ai trong gia đình mình?" even though the pack held "I am Minh Đức, the nephew in Sydney, not Minh Khang."

## Decision

Planner prompt v26 copies the sentence that says which of the same-named people is meant. It does not abstain only because the question uses a shared name. The abstain recheck uses the same rule. Abstain remains required when the units still do not say which person is meant. Citation, crisis, credential, persona, current-belief, fail-closed relevance, empty `states`, and `unverified_order` are unchanged.

## Consequences

- A shared-name identity question can keep the cited distinguishing sentence instead of abstaining.
- Production is not deployed while the live site returns HTTP 402. Pair56 measures `3c79d06`, which does not include this prompt. A later side-by-side VI run against live `433e387` is still required before deploy.
