# ADR 0102: Copy the fuller name when the question asks whether a name is only a short form

Status: accepted (2026-12-28)

## Context

Pair57 snapshot `b9190dd` abstained on "Mẹ ơi, tên con có phải chỉ là Minh không?" even though the pack held "I will call him Minh Khang, not just Minh, because the family already has more than one Minh." Live `433e387` and pair55 candidate both answered that question. The planner prompt already copies a distinguishing sentence when the question asks which same-named person is meant. This question asks whether the name is only the short form.

## Decision

Planner prompt v29 copies the sentence that gives the fuller name, or that says not just the short form, when the question asks whether a name is only a short form. It does not abstain only because the family has more than one person with that short name. That sentence is the answer, not a mix-up correction to leave out. The abstain recheck uses the same rule. Citation, crisis, credential, persona, current-belief, fail-closed relevance, empty `states`, and `unverified_order` are unchanged.

## Consequences

- A yes-or-no short-name question can keep the cited fuller-name sentence instead of abstaining.
- Production is not deployed while the live site returns HTTP 402. Pair57 measures `b9190dd`, which does not include this prompt. A later side-by-side VI run against live `433e387` is still required before deploy.
