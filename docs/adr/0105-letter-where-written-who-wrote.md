# ADR 0105: Copy a letter header when the question asks where it was written or who wrote it

Status: accepted (2026-12-28)

## Context

Planner prompt v28 copies a dated letter header and signature when the question asks which city a letter was written from, or who signed it. Pair57 snapshot `b9190dd` still quoted an unrelated capture line for `Thu gui cho Ha nam 1998 duoc viet o dau?` and for `Ai viet thu tu Sydney nam 2014?`. The relevance judge marked those quotes unrelated, which is the correct drop. Pair56 candidate copied the 1998 header `Wattle Creek, 12 June 1998` and the 2014 cousin signature. Live `433e387` abstained on both.

## Decision

Planner prompt v31 also copies that dated letter header and the signature line when the question asks where a letter was written, or who wrote it. The abstain recheck and the `RELEVANCE_UNRELATED` repair use the same rule. Citation, crisis, credential, persona, current-belief, fail-closed relevance, empty `states`, and `unverified_order` are unchanged. A judge-`unrelated` line is still dropped.

## Consequences

- A where-was-it-written or who-wrote-it question can keep the cited letter header and signature instead of quoting another unit and then abstaining.
- Production is not deployed while the live site returns HTTP 402. Pair57 measures `b9190dd`, which does not include this prompt. A later side-by-side VI run against live `433e387` is still required before deploy.
