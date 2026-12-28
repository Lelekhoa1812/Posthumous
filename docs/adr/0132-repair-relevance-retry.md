# ADR 0132: Retry the relevance judge once after a repair

Status: accepted (2026-12-29)

## Context

The first relevance check retries once when the judge returns no verdict, then fail-closes a hedge plan (ADR 0027). After a relevance repair, the repaired lines were judged only once. A single missed judge dropped a repaired answer that the first path would have retried.

## Decision

A relevance repair whose judge returns no verdict gets one retry on the repaired lines. If that retry also returns no verdict, fail-closed still drops a hedge plan. Unrelated verdicts, empty `states`, citation containment, crisis, credential, persona, and current-belief gates are unchanged.

## Consequences

- A repaired answer can survive one missed judge.
- This is an answer-pipeline change. It is not in pair59 snapshot `5f8ed33`. It needs its own side-by-side VI eval before deploy. Production is not deployed while the live site returns HTTP 402.
