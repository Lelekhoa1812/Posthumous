# ADR 0098: A history question read as past advice still answers from the stories

Status: accepted (2026-12-28)

## Context

The triage screen can read a history question as `advice`. Pair56 pnd-11 asked `Me dat ten cho con trai theo ten nao?` and received the hypothetical-advice reply, even though the question asks what name she gave her son. A present advice request must still be refused.

## Decision

When triage returns `advice` and `asks` is `past`, the concern is cleared and the turn stays on the memorial route. Present advice still escalates. High-stakes advice, crisis, credential, persona, and current-belief are unchanged.

## Consequences

- A question about a name she already gave can be answered from the stories even if triage first reads it as advice.
- Production is not deployed while the live site returns HTTP 402. Pair56 measures `3c79d06`, which does not include this change. A later side-by-side VI run against live `433e387` is still required before deploy.
