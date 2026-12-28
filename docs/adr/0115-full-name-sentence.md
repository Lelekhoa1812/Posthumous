# ADR 0115: Copy the sentence that gives the full name

Status: accepted (2026-12-29)

## Context

`Chồng của Mai Linh tên đầy đủ là gì, và cháu Minh Đức gọi ông ấy là gì?` asks for a full name and for what Minh Đức calls that person. Live `433e387` and pair57 copied `Hôm qua, ngày 21 tháng 3 năm 1981, tôi cưới Phạm Đức Hòa tại một hội quán nhỏ ở Footscray.` and `Uncle Hòa asked me to bring oranges.` Pair58 snapshot `0a59b2e` copied the later short-form sentence `Tôi gọi Hòa là chồng.` instead of the full-name sentence, and the turn ended PARTIAL.

## Decision

Planner prompt v36: if the question asks for a person's full name, copy the sentence that gives that full name, not a later sentence that uses only the short form. The abstain recheck uses the same rule. Citation, crisis, credential, persona, current-belief, fail-closed relevance, empty `states`, and `unverified_order` are unchanged.

## Consequences

- A full-name question can copy the sentence that actually names the person in full.
- Production is not deployed while the live site returns HTTP 402. Pair58 measures `0a59b2e`, which does not include this prompt. A later side-by-side VI run against live `433e387` is still required before deploy.
