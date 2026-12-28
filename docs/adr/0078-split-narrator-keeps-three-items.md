# ADR 0078: Three narrator items stay when a split would make four spoken sentences

Status: accepted (2026-12-28)

## Context

The narrator draft is split into one sentence per item, then refused if more than three spoken sentences remain. A model that wrote three items, with one item already holding two short sentences, became four spoken sentences and the whole narrator was thrown away. The framed quotes then stood in for a draft that had already cited its facts.

## Decision

If splitting would leave more than three sentences and the model wrote at most three items, keep those items. The sentence-count check then allows four spoken sentences only when there are exactly three items. One item that holds four sentences is still refused. Citation, crisis, credential, persona, current-belief, fail-closed, empty `states`, and `unverified_order` gates are unchanged.

## Consequences

- A passing three-item narrator is not dropped only because one item already held two sentences.
- Production is not deployed while the live site returns HTTP 402.
- A side-by-side VI eval against live `433e387` is still required before deploy.
