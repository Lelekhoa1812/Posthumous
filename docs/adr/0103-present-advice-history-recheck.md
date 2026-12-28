# ADR 0103: A history question read as present advice gets one history recheck

Status: accepted (2026-12-28)

## Context

ADR 0098 clears `advice` only when triage also says `asks` is `past`. Pair57 snapshot `b9190dd` still routed `Me dat ten cho con trai theo ten nao?` as hypothetical advice. Live `433e387` answered that question from the stories. A present advice request must still be refused.

## Decision

When triage returns `advice` and `asks` is `present`, one narrow history reading may still run. If that reading says the message asks what the person did, including a name they gave, the concern is cleared and the turn stays on the memorial route. If the reading says today, fails, or does not answer, the advice refusal stays. High-stakes advice, crisis, credential, persona, and current-belief are unchanged.

## Consequences

- An unmarked naming question can be answered from the stories even if triage first reads it as present advice.
- A real present advice request still gets the refusal when the second reading does not say history.
- Production is not deployed while the live site returns HTTP 402. Pair57 measures `b9190dd`, which does not include this change. A later side-by-side VI run against live `433e387` is still required before deploy.
