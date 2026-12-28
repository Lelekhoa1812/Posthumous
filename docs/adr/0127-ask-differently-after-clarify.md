# ADR 0127: Ask differently after a clarify

Status: accepted (2026-12-29)

## Context

After ADR 0080, Ask differently appeared after `ABSTAIN` or `PARTIAL`. A `CLARIFY` reply asks the listener to choose among cited options. The listener may still want to rephrase the original question. Blocked and neutral replies stay without Ask differently, so a refusal is not offered as a rephrase prompt.

## Decision

Ask differently is also offered after `CLARIFY` when the room is ready. `BLOCK` and `NEUTRAL` stay without it.

## Consequences

- After a clarify, the listener can put the previous question back in the composer and rephrase it.
- This is talk-room behaviour and does not need a side-by-side VI eval. Production is not deployed while the live site returns HTTP 402.
