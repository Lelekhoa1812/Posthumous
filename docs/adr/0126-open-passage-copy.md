# ADR 0126: Open more of the cited passage

Status: accepted (2026-12-29)

## Context

The citation sheet button said “Open this story” / “Mở câu chuyện này”. The fetch still opens more of the cited retrieval unit, capped at 8,000 characters, not the whole source asset. The old label promised a whole story the sheet does not open.

## Decision

The button and its loading copy now name more of the cited passage. The fetch, citation containment, and 8,000-character cap are unchanged. Expanding the sheet to the whole source still needs citation review.

## Consequences

- The listener is told that the sheet will show more of the cited passage.
- This is talk-room copy and does not need a side-by-side VI eval. Production is not deployed while the live site returns HTTP 402.
