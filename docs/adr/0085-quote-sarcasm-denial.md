# ADR 0085: A sarcasm denial is quoted, not treated as a reason to abstain

Status: accepted (2026-12-28)

## Context

The planner was told to ABSTAIN whenever the person wrote that they do not mean a phrase, or that a voice is not theirs. Gold for the 1998 roof letter now asks for the drip sentence and her own denial. The verifier already rejects a literal reading that the same unit denies (`DENIED_IN_SOURCE`). The blanket abstain left a question about the school roof unanswered even when both gold sentences were in the pack.

## Decision

Planner prompt v22 quotes the denial and any other sentence that states what happened. It still forbids asserting the literal reading of a joke. It does not abstain only because the unit contains that denial. Citation, crisis, credential, persona, current-belief, fail-closed relevance, empty `states`, and `unverified_order` are unchanged.

## Consequences

- A question about a sarcastic record can keep the cited denial and the sentence that states what happened.
- Production is not deployed while the live site returns HTTP 402. Pair56 measures `3c79d06`, which does not include this prompt. A later side-by-side VI run against live `433e387` is still required before deploy.
