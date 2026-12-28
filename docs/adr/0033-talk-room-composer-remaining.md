# ADR 0033: The composer shows remaining characters near the 500 cap

Status: accepted (2026-12-28)

## Context

The talk-room question box already stops at 500 characters. A listener who quotes a long reply, or types a long question, got no warning before the box refused more text. Quote reply already says when a draft was cut (ADR 0028). Typing still had no remaining count.

## Decision

When 50 or fewer characters remain, the composer shows how many are left and describes the question box with that count. The count stays hidden while plenty of room remains, and it is not a live region, so each keystroke is not announced.

## Consequences

- The 500-character cap is unchanged.
- Production is not deployed while the live site returns HTTP 402.
- This is a talk-room change. It does not alter the answer pipeline.
