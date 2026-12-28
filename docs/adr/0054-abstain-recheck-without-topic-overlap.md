# ADR 0054: A planner abstain gets a second look even when the question shares no topic word

Status: accepted (2026-12-28)

## Context

After a planner abstain, the turn looked once more only when the question shared a topic word with the pack. A question phrased unlike the record, or asked in the other language, skipped that second look even when the pack still held text. That is the case where a first plan is most likely to miss a paraphrase.

## Decision

The second look runs when the question has topic words and the pack has text. An empty question, or a pack with no text, still keeps the quick abstain. The second plan still goes through the same verification, entailment, and relevance checks. Citation, safety, fail-closed relevance, empty `states`, and `unverified_order` are unchanged.

## Consequences

- A planner miss on a paraphrased or cross-lingual question can still be recovered.
- A genuine abstain costs one extra plan call.
- Production is not deployed while the live site returns HTTP 402. A side-by-side VI run against live `433e387` is still required before deploy.
