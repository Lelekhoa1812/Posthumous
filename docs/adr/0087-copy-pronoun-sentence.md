# ADR 0087: Copy a pronoun sentence when the same unit already names the asked person

Status: accepted (2026-12-28)

## Context

A question for Trần Thị Mai's birth year could abstain even when the pack held "She was born in 1950." The previous sentence in that letter names her. The planner was told that copied sentences must be about the person the question names, and a pronoun sentence does not itself contain that name.

## Decision

Planner prompt v24 copies a she, he, or it sentence when an earlier sentence in the same unit names the asked person or thing. It also copies that naming sentence when the pronoun sentence alone would not show who or what is meant. It does not abstain only because the answering sentence uses a pronoun. Citation, crisis, credential, persona, current-belief, fail-closed relevance, empty `states`, and `unverified_order` are unchanged.

## Consequences

- A birth-year or similar question can keep the cited pronoun sentence instead of abstaining.
- Production is not deployed while the live site returns HTTP 402. Pair56 measures `3c79d06`, which does not include this prompt. A later side-by-side VI run against live `433e387` is still required before deploy.
