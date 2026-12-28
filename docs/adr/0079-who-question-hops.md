# ADR 0079: A one-clause who-question still hops for the named person

Status: accepted (2026-12-28)

## Context

The second hop ran only for two-part questions. "Who was the card written for?" is one clause, so the hop never searched the person named in the first retrieval. The later birth or date fact then depended on that first pack alone.

## Decision

A question that asks who, whom, whose, or Vietnamese `ai` still hops when the first pack names someone the question does not. A when-question that already names the person does not hop for that reason. Citation and safety gates are unchanged.

## Consequences

- A one-clause who-question can retrieve the named person's other facts.
- Production is not deployed while the live site returns HTTP 402.
- A side-by-side VI eval against live `433e387` is still required before deploy.
