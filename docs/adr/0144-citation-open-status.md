# ADR 0144: Announce first citation open in a status region

Status: accepted (2026-12-29)

## Context

On the first citation tap, the sheet opened with the generic title “From their stories” and wrote “Opening this passage…” into the excerpt paragraph. That paragraph is not a live region. Opening more of the passage later already used a status notice.

## Decision

The first-open wait stays in a mounted status region. The dialog title uses the citation’s story label when that label is already on the line.

## Consequences

- Assistive technology can hear that the cited passage is opening.
- Citation containment is unchanged. The sheet still opens the cited retrieval unit.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
