# ADR 0013: Jev shadow monitor for citation relevance (flag off)

- Status: Proposed. Shipped behind `JEV_SHADOW_ENABLED`, default off. Not enabled in any environment.
- Research and measurements: `docs/research/jev-typesafe.md`
- Deviates from AGENTS.md invariant 5 (model calls go through `@posthumous/router`). This is a typed decision API, not a text completion, so it has its own client in `packages/answer/src/jev-shadow.ts`. The deviation is only accepted while the monitor is shadow-only and off.
- Invariant 7 (no subject content in logs or telemetry): the log line carries numbers and flags only. The question and the quote are sent to Jev and never logged.

## Context

The planner sometimes cites a sentence that does not answer the question asked. Two cases were confirmed on the synthetic VI set: an answer to "did she return to Huế after 2006?" cited the 2006 visit, and an answer to "does she like gardening?" cited a lemon-tree planting. The deterministic verifier and the entailment check pass both, because the quote matches the proposition word for word and the check does not test whether the sentence answers the question.

Jev's `noul` question returns a probability. On a synthetic benchmark (246 live calls, two runs) it ranks "answers this question" above "related event" with ROC AUC about 0.94. Scores below 0.15 caught 88% of mismatched pairs and flagged 11% of matched pairs. On real citations from the last full VI run the same threshold flagged about 14% of correct citations, so it cannot reject an answer on its own.

## Decision

1. Add an optional, fire-and-forget shadow call after an answer is returned (`packages/services/src/talk.ts`). It scores each grounded utterance (DIRECT or CORROBORATED), at most six per answer, with pinned model `jev-1.14.0`, a 3 second timeout, and no retries.
2. It never changes an answer, a route, a citation or a latency. Errors are recorded as numbers and never thrown.
3. Off unless `JEV_SHADOW_ENABLED` is the literal `true` and `JEV_TYPESAFE_API_KEY` is set. With the flag off there is no call, no log and no dependency on Jev.
4. The default sink logs one JSON line of index, kind, score, flag, latency and error code. It contains no question, quote, answer text or identifiers beyond the turn index.

## Privacy gate (blocks enabling in production)

Turning the flag on in any environment that serves real subjects sends their memoir text and the viewer's question to a third party. Before that, all of these must hold:

- Jev's retention terms are read and recorded here. Read 2026-12-15 (`docs.typesafe.ai/legal`, `typesafe.ai/legal/data-processing` dated Apr 2026, `typesafe.ai/legal/privacy-policy` dated Nov 2025):
  - Request and response retention: **not stated** as a period. The DPA says data is kept "for as long as necessary" for the purpose. The DPA covers personal data only, so it is unclear whether prompts and outputs are covered.
  - Zero data retention: offered for enterprise customers on request. Plan terms not read.
  - Training: the privacy policy says inputs are not used to train or fine-tune models. It also allows "anonymized or aggregated data" with no defined scope against inputs.
  - Hosting: United States. EU SCCs and UK addendum apply to transfers. Sub-processor list not read.
  - Deletion on request: general wording only, no timeframe.
  - The pages carry inconsistent dates, so the current version must be confirmed with TypeSafe.
  - Result: the gate is **not closed**. Retention for request data is unknown and needs written confirmation from TypeSafe, or a ZDR enterprise agreement, before any real subject text is sent.
- The owner approves in writing for each environment.
- A DPIA or equivalent note exists for the data flow.

Until then the flag may be enabled only with synthetic fixtures.

## Flag-on criteria

Enable only when all of these are met:

- The privacy gate above is closed.
- A shadow run on real or realistic traffic shows the flag rate, the error rate and the latency are within the thresholds set in this ADR at review.
- A hard-negative benchmark (same file, same question family) confirms the separation holds.
- The qa-tester and agentic-verifier checks pass on the integration.

If Jev is judged not feasible, the flag stays off and this ADR is marked Rejected.

## Consequences

- Operational cost is about 320 input tokens per scored citation, at the published price of $0.042 per million tokens. This is a paid provider, so it needs approval under the provider budget rule.
- A new outbound dependency exists in code, and the monitor is the only caller.
- Removing the feature is deleting `packages/answer/src/jev-shadow.ts`, its tests, the call in `talk.ts` and the env names.
