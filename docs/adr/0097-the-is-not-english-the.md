# ADR 0097: Do not treat Vietnamese thế typed as the as English

Status: accepted (2026-12-28)

## Context

A Vietnamese question typed without accents can end in `the` for `thế`. `sentenceLanguage` counted that word as the English function word `the`, so a Vietnamese room answered in English. Pair56 pnd-05 asked `Me cuoi chong vao ngay nao the?` and abstained with the English line `Couldn't find that in their stories.`

## Decision

When a sentence has no Vietnamese marks and its only English function word is `the`, and the coarse text language is Vietnamese, `sentenceLanguage` returns null. The turn then keeps the room language. English questions that use other English function words stay English.

## Consequences

- A Vietnamese room keeps Vietnamese fixed lines when the listener types `thế` as `the`.
- Production is not deployed while the live site returns HTTP 402. Pair56 measures `3c79d06`, which does not include this change. A later side-by-side VI run against live `433e387` is still required before deploy.
