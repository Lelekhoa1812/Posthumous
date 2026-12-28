# ADR 0055: The narrator may use parentheses

Status: accepted (2026-12-28)

## Context

The narrator check treated parentheses as markup and refused any sentence that used them. A relative telling a story can add a short aside in parentheses, such as a date or a source note. Square brackets, markdown marks, and newlines are still not spoken prose.

## Decision

`composeProblems` no longer flags parentheses as markup. Square brackets, `* # \` | < >`, and newlines still fail. The other narrator checks still apply: a parenthetical aside may not add a new name, number, or fact the cited quotes do not hold. Citation, safety, fail-closed relevance, empty `states`, and `unverified_order` are unchanged.

## Consequences

- A narrator sentence may use parentheses for a short aside.
- Bracketed markup is still refused.
- Production is not deployed while the live site returns HTTP 402. A side-by-side VI run against live `433e387` is still required before deploy.
