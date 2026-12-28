# ADR 0091: A gap sentence for a standalone question keeps that question's words

Status: accepted (2026-12-28)

## Context

The narrator gap check allowed words from the previous question. Pair56 snapshot `3c79d06` answered the Melbourne arrival order question with a gap line about the earlier wedding question, even though the new question stood on its own.

## Decision

When the current question is not context-dependent, the gap sentence is checked against the current question only. A follow-up that points back may still use the earlier question's words. Citation, crisis, credential, persona, current-belief, fail-closed relevance, empty `states`, and `unverified_order` are unchanged.

## Consequences

- A standalone question no longer keeps a "not found" line about the previous topic.
- A short follow-up can still name the earlier topic in its gap line.
- Production is not deployed while the live site returns HTTP 402. Pair56 measures `3c79d06`, which does not include this check. A later side-by-side VI run against live `433e387` is still required before deploy.
