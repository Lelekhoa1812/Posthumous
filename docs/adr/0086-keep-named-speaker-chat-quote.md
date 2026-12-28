# ADR 0086: Keep a first-person chat quote when the speaker prefix names the asked person

Status: accepted (2026-12-28)

## Context

A who-question could lose the person's own chat sentence. Grounding replaced "I will bring the blue teapot" with an earlier line that only asked that person to bring it, because the first-person sentence did not itself contain the name. The chat speaker prefix already named the asked person. The planner was also told never to quote a bare first-person sentence from a multi-speaker unit.

## Decision

When a who-or-which question quotes a first-person chat sentence, and that line's speaker prefix names the asked person, keep the quoted sentence. Planner prompt v23 may copy that sentence. A first-person sentence with no speaker prefix can still be replaced by a same-unit sentence that names the person. Citation, crisis, credential, persona, current-belief, fail-closed relevance, empty `states`, and `unverified_order` are unchanged.

## Consequences

- A chat answer stays the speaker's own sentence instead of being swapped for a nearby request that only names them.
- Production is not deployed while the live site returns HTTP 402. Pair56 measures `3c79d06`, which does not include this change. A later side-by-side VI run against live `433e387` is still required before deploy.
