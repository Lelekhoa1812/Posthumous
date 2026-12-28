# ADR 0130: Citation errors name the cited passage

Status: accepted (2026-12-29)

## Context

ADR 0126 and ADR 0129 renamed the citation button and loading copy to the cited passage. The error and hidden-source lines still said “story”.

## Decision

If the cited passage cannot open, the sheet says “That passage could not open. Try again.” / “Chưa mở được đoạn đó. Hãy thử lại.” If it is hidden, the sheet says “That passage is not open to you.” / “Đoạn đó chưa mở cho bạn.” The fetch and citation containment are unchanged.

## Consequences

- Citation error copy matches the passage the sheet actually opens.
- This is talk-room copy and does not need a side-by-side VI eval. Production is not deployed while the live site returns HTTP 402.
