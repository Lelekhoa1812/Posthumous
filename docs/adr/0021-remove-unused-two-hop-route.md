# ADR 0021: Remove the unused two-hop HTTP route

Status: accepted (owner decision, 2026-12-28)

## Context

Commits `6a3434a` and `4f23c68` added a parallel two-hop stack: `POST /api/v1/talk/[sessionId]/two-hop`, `talkVoiceTwoHop`, `routeTwoHop`, `resolveTwoHop`, `personBlock`, and matching contracts and evals. No web component or talk client called the route. The live Listening-room turn already answers two-part questions through `retrieve()` and `packages/answer/src/retrieve/second-hop.ts`.

The unused stack also carried a deterministic wrong-person refusal. `personBlock` treated capitalised tokens such as "Em" and "Melbourne" as people and refused milestone questions. That rule had already been removed from the live turn in `d164ff9`. Leaving the unused route in the tree kept a second, unwired answer path that a later client could call with names the browser asserted.

## Decision

1. Delete the unused two-hop HTTP route and the modules that existed only to serve it: `talk-voice-two-hop`, `two-hop-router`, `resolve-two-hop`, `two-hop-pack`, `factline`, `trap`, `person-block`, `contracts/two-hop`, and the two-hop / wrong-person eval helpers.
2. Keep live two-part retrieval. `retrieve()` still runs one code-only second hop when a two-part question's top units name someone the question does not. Names remain retrieval candidates only. The planner, verifier, grounding and relevance judge still decide what is said.
3. A question that names another person is planned from the stories. The live turn does not refuse it because a capitalised token differs from the subject's display name.

## Consequences

- The public talk API no longer serves `/api/v1/talk/[sessionId]/two-hop`. No known client used it.
- Citation, consent, RLS and safety routes stay on the live turn. This ADR does not loosen those gates.
- Coverage, latency and a side-by-side Vietnamese eval against live `433e387` remain open. Production is not deployed from this change while the live site returns HTTP 402.
