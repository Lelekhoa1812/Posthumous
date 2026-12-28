# ADR 0076: A spaced dash or slash still joins a two-part question

Status: accepted (2026-12-28)

## Context

Two-part hop detection already treated "and", "và", a comma, a semicolon, a colon, and two question marks as joins. A listener who wrote "Who was the card written for — when was that person born?" or used a spaced slash did not hop for the second fact. A date slash such as `19/8/1986` is not a join.

## Decision

A spaced dash (`—`, `–`, or `-`) or a spaced slash joins a two-part question. A clock time and an unspaced date slash stay single-part. Citation and safety gates are unchanged.

## Consequences

- More two-part phrasings can hop for the second fact.
- Production is not deployed while the live site returns HTTP 402.
- A side-by-side VI eval against live `433e387` is still required before deploy.
