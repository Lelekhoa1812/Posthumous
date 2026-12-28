# ADR 0074: A follow-up after a cut turn still gets the history rewrite

Status: accepted (2026-12-28)

## Context

After a cut turn, `isContextDependent` already treated the next question as leaning on history. `buildContextRewrites` still called that check without history, so a follow-up such as "Tell me about Houston" after a cut stayed a single raw rewrite and never borrowed the earlier topic.

## Decision

`buildContextRewrites` passes history into `isContextDependent`. After a cut, a follow-up that would otherwise stand alone still gets the history-anchored rewrite. Independent questions with no cut stay single-rewrite. Citation and safety gates are unchanged.

## Consequences

- A listener who continues after a cut can still retrieve the earlier topic.
- Production is not deployed while the live site returns HTTP 402.
- A side-by-side VI eval against live `433e387` is still required before deploy.
