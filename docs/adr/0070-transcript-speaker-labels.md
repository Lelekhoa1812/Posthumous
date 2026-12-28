# ADR 0070: Transcript lines name who is speaking

Status: accepted (2026-12-28)

## Context

The saved conversation file already labels the listener as You and the reply as Reply. On screen, the question and each reply line were bare text, so a screen reader or a glance could not tell who spoke.

## Decision

Each question is labelled with the existing You / Bạn wording. Each reply that has lines is labelled with the person's display name. Answer text, citations, and safety wording are unchanged.

## Consequences

- A listener can tell the question from the reply without relying on alignment alone.
- Production is not deployed while the live site returns HTTP 402.
