# ADR 0073: A pronoun follow-up stays context-dependent when it also names a place

Status: accepted (2026-12-28)

## Context

A follow-up such as "When was she born in Houston?" or "Cô ấy sinh ở Melbourne năm nào?" names a place with a capital letter. The context check treated that capital as a new subject and dropped the previous turn, so retrieval searched the place without the person the listener was still asking about.

## Decision

A pronoun still points back when the same question also names a place. The previous turn stays in the retrieval rewrite. Citation, crisis, credential, persona, current-belief, fail-closed, empty `states`, and `unverified_order` gates are unchanged.

## Consequences

- Follow-ups that keep a pronoun and add a place can still find the earlier person.
- Production is not deployed while the live site returns HTTP 402.
- A side-by-side VI eval against live `433e387` is still required before deploy.
