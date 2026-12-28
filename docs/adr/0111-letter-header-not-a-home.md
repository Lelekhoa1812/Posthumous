# ADR 0111: A letter header is not a home

Status: accepted (2026-12-28)

## Context

Pair57 snapshot `b9190dd` answered `Em ơi, lúc mới sang Melbourne em ở khu nào?` and the follow-up `Lúc đó mẹ ở đâu?` by quoting the 1982 letter header `Footscray, 10 May 1982`. The gold lines are the 1979 arrival sentences `I arrived in Melbourne on 14 February 1979.` and `I am staying in Footscray.` Live `433e387` abstained on the first question and answered the follow-up from those gold lines. The planner already copies a dated letter header when the question asks about that letter. These questions ask where someone stayed.

## Decision

Planner prompt v33 says a dated letter header is not the answer to where someone lived or stayed, unless the question asks where that letter was written. The abstain recheck and the `RELEVANCE_UNRELATED` repair use the same rule. Citation, crisis, credential, persona, current-belief, fail-closed relevance, empty `states`, and `unverified_order` are unchanged. A judge-`unrelated` line is still dropped.

## Consequences

- A where-did-they-stay question keeps the cited staying sentence instead of a later letter header that happens to name the same suburb.
- Production is not deployed while the live site returns HTTP 402. Pair57 measures `b9190dd`, which does not include this prompt. A later side-by-side VI run against live `433e387` is still required before deploy.
