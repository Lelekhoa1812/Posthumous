# ADR 0075: A second hop may read a name from a later first-hop unit

Status: accepted (2026-12-28)

## Context

The second hop read names only from the top three first-hop units. A two-part question could miss the person named in the fourth unit, so the hop never searched for that person. Reading every unit also picked up a sentence-start ordinary word such as "Nothing".

## Decision

Hop names may come from any first-hop unit. A single capital at the start of a unit is kept only when the unit is that name, or the name is followed by a comma. At most two names still start a hop. Citation and safety gates are unchanged.

## Consequences

- A two-part question can hop on a name that ranked below the first three units.
- Production is not deployed while the live site returns HTTP 402.
- A side-by-side VI eval against live `433e387` is still required before deploy.
