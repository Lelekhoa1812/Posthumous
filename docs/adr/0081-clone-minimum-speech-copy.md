# ADR 0081: Landing and studio copy state the real clone speech minimums

Status: accepted (2026-12-28)

## Context

ADR 0011 already said the landing line of thirty seconds was wrong. English clone needs about two and a half minutes of clear speech (60 s cut plus 77 s held out). Vietnamese clone needs about four and a half minutes (60 s cut plus 200 s held out). The studio still told the family to set aside twenty seconds for the speaker check, which ADR 0011 also said is not enough.

## Decision

Landing copy now states the English and Vietnamese clone minimums. The `held_out_short` reason states the real held-out holds: about one and a quarter minutes of English, or about three and a half minutes of Vietnamese. The old thirty-second and twenty-second lines are gone from those surfaces.

## Consequences

- A family reading the landing or the activation checklist sees the speech length the cut and speaker check actually need.
- Production is not deployed while the live site returns HTTP 402.
