# ADR 0145: Show the cited excerpt on the citation button

Status: accepted (2026-12-29)

## Context

Each cited line already carries the cited span. The citation button showed only the story title. The listener had to open the sheet to see the words.

## Decision

The citation button shows a short form of `source.excerpt` under the story title, and uses that same text as the hover title. The sheet fetch stays as it is.

## Consequences

- The cited words are visible before the sheet opens, including on touch.
- Citation containment is unchanged. The sheet still opens the cited retrieval unit.
- Production is not deployed while the live site returns HTTP 402. Browser check of the signed-in room stays blocked by 402.
