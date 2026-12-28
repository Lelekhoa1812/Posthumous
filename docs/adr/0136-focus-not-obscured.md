# ADR 0136: The axe audit checks that keyboard focus is not entirely obscured

Status: accepted (2026-12-29)

## Context

P11 asked for a dedicated WCAG 2.4.11 focus-not-obscured check. The axe audit already tabbed once to confirm a visible first target. It did not check later focused controls.

## Decision

The public axe audit now tabs through visible controls on each light and dark public route. A focused control fails only when every sampled point is covered by something else. Partial overlap stays allowed, matching the WCAG 2.4.11 minimum.

## Consequences

- CI fails if a sticky header, banner, or other author-created layer fully hides a focused control on a public route.
- A first full run failed once on `/vi` at tablet width because the page had not finished rendering (`h1Count` 0). A re-run of `/vi` and a full 39/39 re-run both passed. That heading miss is treated as a load flake, not a missing heading.
- This does not change answers. Production is not deployed while the live site returns HTTP 402.
