# ADR 0117: Let the repair judge settle a gap after a relevance repair

Status: accepted (2026-12-29)

## Context

T169 lets a judged complete answer stay complete when an extra line was dropped. That check read the first relevance judge. After an unrelated quote, the turn re-plans and judges the new lines. The first verdict is about the quote that was replaced. If the repair plan said PARTIAL and the repair judge said the kept line answers, the turn still ended PARTIAL because the first combined verdict was `unrelated`.

## Decision

After a relevance repair that returns a judged plan, `settledByJudge` uses the repair judge's combined verdict. If no repair judge ran, it still uses the first judge. A kept line left partial still keeps the gap. Citation, crisis, credential, persona, current-belief, fail-closed relevance, empty `states`, and `unverified_order` are unchanged. An unrelated verdict with copied `states` still drops that quote.

## Consequences

- A relevance repair that the second judge says answers is not kept PARTIAL only because the first quote was unrelated.
- Production is not deployed while the live site returns HTTP 402. Pair58 measures `0a59b2e`, which does not include this check. A later side-by-side VI run against live `433e387` is still required before deploy.
