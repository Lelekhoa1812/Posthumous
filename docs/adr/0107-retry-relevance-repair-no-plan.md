# ADR 0107: Ask for one more relevance repair when the first repair returns no plan

Status: accepted (2026-12-28)

## Context

When every judged quote was unrelated and another unit touched the question, the turn asked for one targeted re-plan. If that re-plan returned nothing, the turn abstained even though the gold sentences were still in the pack. Pair57 snapshot `b9190dd` did this on pnd-27, pnd-28, pnd-29, and pnd-32. The first plan already retries once when no plan comes back (ADR 0090). The relevance repair did not.

## Decision

If the relevance repair returns no plan and the turn is not cancelled, the turn asks for that repair once more. The retry uses a free ledger step: 11 when the first relevance repair used 7, or 13 when an earlier repair already used 7 and 11. The second plan still goes through verification, entailment, and relevance. If the second repair is also missing, the turn still abstains. A judge-`unrelated` line is still dropped. Citation, crisis, credential, persona, current-belief, fail-closed relevance, empty `states`, and `unverified_order` are unchanged.

## Consequences

- A single missed relevance-repair call can still answer from a pack that already holds the gold sentences.
- A cancelled turn does not start the second repair.
- Production is not deployed while the live site returns HTTP 402. Pair57 measures `b9190dd`, which does not include this retry. A later side-by-side VI run against live `433e387` is still required before deploy.
