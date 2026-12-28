# ADR 0026: An answered reply can be quoted into a follow-up

Status: accepted (2026-12-28)

## Context

Copy reply (ADR 0025) lets a listener take one answered reply elsewhere. A follow-up still required selecting those words by hand and pasting them into the composer.

## Decision

An answered reply that is not a crisis reply shows Quote reply. The composer receives the same visible line texts as Copy reply, each line prefixed with `> `, and the composer is focused. Crisis wording is never offered. The draft is cut to the composer's 500-character limit.

## Consequences

- Quote stays in the browser. Nothing is uploaded, and the quoted text is not logged.
- A reply longer than 500 characters is truncated in the composer; Copy reply still holds the full text.
- Production is not deployed while the live site returns HTTP 402.
