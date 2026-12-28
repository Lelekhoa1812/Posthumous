# ADR 0022: Past-perfect forgiveness questions are history

Status: accepted (2026-12-28)

## Context

Audit E1 already treats past forgiveness as a history question the stories may answer: "Did you forgive your father?", "Were you able to forgive your brother?", "Bà có tha thứ cho ông không?". Forgiveness of the listener now ("Do you forgive me?", "Bà có tha thứ cho con không?") stays `CURRENT_BELIEF`.

The English present-perfect form "Has she forgiven him?" still matched `BELIEF` (`/\bforgiv/`) and missed `pastForgiveness`, which only recognised `did` / `had` / `forgave` / `able to forgive`. The live turn therefore refused a past-history question as a current belief.

## Decision

1. `pastForgiveness` also treats "has/have you/she/he forgiven …" as history, unless the object is the listener (`forgiven me` / `forgiven us`).
2. Present forgiveness of the listener, and requests to announce forgiveness now, stay on `CURRENT_BELIEF`.
3. Crisis, credential, persona, citation and consent gates are unchanged.

## Consequences

- "Has she forgiven him?" and "Has she forgiven her father?" plan from the stories.
- "Has she forgiven me?" remains a current-belief refusal.
- This is a routing change, not a citation change. A side-by-side Vietnamese eval is still required before the next production deploy, together with the other undeployed `main` commits, once the live site is no longer HTTP 402.
