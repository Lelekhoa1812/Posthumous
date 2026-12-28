# ADR 0093: Keep her birth-year denial when the question asks how she answered

Status: accepted (2026-12-28)

## Context

A question that names a birth year still goes through the birth-year dispute rewrite. That rewrite keeps one sentence per year and prefers the cousin note over "Tôi không sinh năm 1949." When the question also asks how she answered, the denial is the gold reply and was dropped.

## Decision

When the question asks how she answered, the rewrite also keeps a same-year denial sentence, and the turn is not marked as a gap only because two birth years appear. A yes-or-no birth-year question that does not ask how she answered still keeps the earlier two-sided rewrite. Citation, crisis, credential, persona, current-belief, fail-closed relevance, empty `states`, and `unverified_order` are unchanged.

## Consequences

- A question about a 1949 record and her reply can keep the cited denial.
- Production is not deployed while the live site returns HTTP 402. Pair56 measures `3c79d06`, which does not include this rewrite. A later side-by-side VI run against live `433e387` is still required before deploy.
