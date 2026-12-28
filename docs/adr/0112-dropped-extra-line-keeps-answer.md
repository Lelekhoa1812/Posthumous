# ADR 0112: A dropped extra line does not keep a gap

Status: accepted (2026-12-28)

## Context

Pair57 snapshot `b9190dd` quoted the gold recipe-card line `For Thu Hà` for `Thẻ công thức canh chua cá viết cho ai?`. The relevance judge said that line answers the question. The turn still ended PARTIAL, with the gap line `Không tìm thấy thêm về điều này trong các câu chuyện.` Live `433e387` and pair56 cand both answered. The narrator draft had been refused for `unknown_new_words`, so the framed quote stayed, and a dropped extra line kept `gap` true even after the judge said the kept line answers.

The same turn already drops the planner's UNKNOWN line when the judge says the kept lines answer. A dropped extra line was still treated as a missing fact.

## Decision

When the relevance judge says the kept lines answer the question, and no kept line is left partial, a dropped extra line no longer keeps the gap. A birth-year dispute still keeps its gap. Citation, crisis, credential, persona, current-belief, fail-closed relevance, empty `states`, and `unverified_order` are unchanged. A judge-`unrelated` line is still dropped.

## Consequences

- A complete cited answer is not marked partial only because an extra unverified line was dropped.
- Production is not deployed while the live site returns HTTP 402. Pair57 measures `b9190dd`, which does not include this change. A later side-by-side VI run against live `433e387` is still required before deploy.
