# ADR 0053: The planner may copy three facts when the question asks for them

Status: accepted (2026-12-28)

## Context

The planner prompt allowed at most two propositions besides the UNKNOWN line. A question with three parts (who, when, and where) could keep only two cited facts, even when the third sat in the pack. The plan schema already allowed four propositions, and the narrator already allows three sentences.

## Decision

Planner prompt v18 allows at most three propositions besides the UNKNOWN line. Another proposition is still allowed only when the earlier ones leave a part of the question unanswered. Background lines, roster lines, and details the question did not ask for stay out. Citation, safety, fail-closed relevance, empty `states`, and `unverified_order` are unchanged.

## Consequences

- A three-part question can keep three cited facts.
- A one-fact question still copies only the sentence that answers it.
- Production is not deployed while the live site returns HTTP 402. A side-by-side VI run against live `433e387` is still required before deploy.
