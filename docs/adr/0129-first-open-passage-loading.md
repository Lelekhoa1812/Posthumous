# ADR 0129: First citation open names this passage

Status: accepted (2026-12-29)

## Context

ADR 0126 renamed the citation button to “Open more of this passage” and reused that loading copy on the first tap. The first tap has not asked for more yet. It opens the cited window.

## Decision

The first citation open says “Opening this passage…” / “Đang mở đoạn này…”. Opening more still says “Opening more of this passage…” / “Đang mở thêm đoạn này…”. The fetch, citation containment, and 8,000-character cap are unchanged.

## Consequences

- The first tap no longer claims that more of the passage is already being opened.
- This is talk-room copy and does not need a side-by-side VI eval. Production is not deployed while the live site returns HTTP 402.
