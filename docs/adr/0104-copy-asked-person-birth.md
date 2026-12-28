# ADR 0104: Copy the asked person's birth sentence

Status: accepted (2026-12-28)

## Context

Pair57 snapshot `b9190dd` abstained on `Con trai me sinh ngay nao?` after the planner quoted Thu Hà's birth lines. The relevance judge marked those lines unrelated, which is the correct drop. Pair56 candidate and live `433e387` both copied `On 4 May 1982 our son was born in Melbourne.` The pack held both births. The planner already says copied sentences must be about the person the question names. A birth question still picked the other person's birth.

## Decision

Planner prompt v30 copies the sentence that says the asked person was born when the question asks when a named person or a relative was born. It does not copy a birth sentence about someone else. The abstain recheck and the `RELEVANCE_UNRELATED` repair use the same rule. Citation, crisis, credential, persona, current-belief, fail-closed relevance, empty `states`, and `unverified_order` are unchanged. A judge-`unrelated` line is still dropped.

## Consequences

- A son's birth-date question can keep the son's cited birth sentence instead of quoting another person's birth and then abstaining.
- Production is not deployed while the live site returns HTTP 402. Pair57 measures `b9190dd`, which does not include this prompt. A later side-by-side VI run against live `433e387` is still required before deploy.
