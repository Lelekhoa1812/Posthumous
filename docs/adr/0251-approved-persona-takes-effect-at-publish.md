# ADR 0251: An approved persona takes effect at the next publish

Status: accepted (2026-12-30, owner decision).

## Context

Approval (ADR 0248) changed nothing: publishing never attached a persona version, so no conversation used one. Nothing in the app could create a draft either.

## Decision

- A new snapshot takes the approved persona for all listeners, in the memorial's language when there is one, and only while every passage it learned from is still usable. A group persona is not attached, because a snapshot holds one persona for everyone who talks to it.
- Migration 0068 revokes a draft, approved or retired persona in the same transaction that restricts, withdraws, reassigns or rewrites any passage in its evidence. A persona holds phrases copied from those passages, and the runtime checks only the version's state. The studio does not show a revoked version's phrases.
- Migration 0068 also narrows who reads an approved persona: the memorial's own members, and for a group style only that group. Before it, any member of the workspace could.
- Stewards who may approve can also build a draft. A draft changes nothing, so it needs no step-up code. A new draft retires the older one.
- The studio shows what material exists, how the style reads for each group, and a comparison of up to three of the persona's own passages with the generated wording. The two are labelled, no free text is accepted, nothing is saved, and it is limited to 10 an account every 10 minutes.

## Consequences

- Approving a new version retires the old one, so a published memorial uses no learned style until it is published again.
- Restricting a passage removes the style at once. Building and approving a new draft brings it back.
- The comparison calls a model. Without a usable answer it shows the original wording.
- BUILD.md's pronunciation test is not built.
