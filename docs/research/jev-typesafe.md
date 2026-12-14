# Jev (TypeSafe AI): integration assessment

Date: 2026-12-15. Status: research and probe only. No runtime code added. Decision needed before any integration (see "Decisions for the owner").

## What Jev is

Jev is TypeSafe AI's hosted decision model. It returns typed answers instead of generated text: a noul (yes/no) probability, a choice with probabilities, a score on an ordered scale, or a box (image region). Sources: the official docs at docs.typesafe.ai (quickstart, models, API reference, errors), read through a subagent on 2026-12-15, and the probes below.

Verified from official docs (read 2026-12-15):

- Endpoint `POST https://api.typesafe.ai/v1/systemone`, `Authorization: Bearer <key>`. Model list at `GET https://api.typesafe.ai/v1/models`, which returned `jev-latest` and `jev-preview` on the live key.
- Request requires `model`, `state`, `questions`. Question types: `noul`, `choice`, `score`, `box`. The API has no explicit abstain value; uncertainty appears as `confidence` and the spread of `probabilities`.
- Models: `jev-1.14.0` (box supported) and `jev-1.13.0` (no box). `jev-latest` resolves to `jev-1.14.0`. Context 64k per request, 32k per question; long context (262k) needs a header.
- Price: $0.042 per million input tokens, output free (docs). Aggregators list a different input price, so the docs figure is the one to trust.
- Data: "Jev is not trained on customer requests or responses." Retention and zero-data-retention terms are on the legal page, which was not read. **Unknown: how long inputs are kept.**
- Rate limits are per organisation and set in the console; timeouts are not documented.
- SDKs: `typesafe-sdk` (Python 3.10+), `@typesafe-ai/sdk` (Node 22+). Third-party routes exist (Vercel AI Gateway, Cloudflare, Netlify, OpenRouter). Third-party pages conflicted on the current version and price, so the official docs were used.

## Live probes (2026-12-15, real key from `.env`, key never printed)

| Probe | Question | Score | Expected |
|---|---|---|---|
| models | list | HTTP 200 | pass |
| minimal noul | "Does the text say the author was born in 1948?" | 0.99 | yes |
| ut-25 defect | "Does this text say the author returned to Huế after 2006?" on a 2006 visit sentence | 0.03 | no |
| ut-25 control | "Does this text say the author visited Huế in 2006?" | 0.99 | yes |
| ut-07 defect | "Does this text say the author likes gardening?" on a lemon-tree planting sentence | 0.26 | no |
| ut-07 control | "Does this text say the author planted a lemon tree in 2021?" | 0.99 | yes |
| choice | "did she start teaching right after arriving in 1979?" on a 1988 teaching line | "no" | no |

On these hand-built pairs, Jev separates "answers the exact question" from "related event" cleanly.

## Calibration against real pipeline output

I scored all 139 DIRECT and CORROBORATED citations from the last full VI run on the same commit (v12 planner, run 4) with the question "Does this text directly answer this question?":

- Citations whose span is in the gold set (n=130): mean 0.52, min 0.08, max 0.96.
- Citations outside gold (n=9): mean 0.40.
- At threshold 0.5 it flags 65 citations, 60 of them in gold.

Conclusion: the strict wording does not match what gold means. Gold spans support a statement, and many correct citations give background for an answer rather than answering the question word for word. **Jev is not calibrated as a pass/fail gate for the current citation model.** A gate would fail nearly half of correct answers.

## Where Jev could fit (ranked)

1. **Shadow-mode question-relevance check** (lowest risk, recommended first). Run Jev on each planned proposition with the question and the cited sentence, log the score only, and do not change any answer. Measure separation against the gold labels and the four known bad items (ut-07, ut-25, mt-03-t2, mt-10-t4) over repeats before any gating decision. Needs the privacy decision below.
2. **Calibrated gate for the unknown-as-answer defect** (only after shadow data). Scope it to the case the probes handle well: a DIRECT citation for a question with an ABSTAIN gold outcome. Do not apply it to all citations.
3. **Ambiguity and multi-speaker triage** (later). The `choice` type fits "which of these people is meant?" routing. The existing planner already handles this in prose; it would need its own evaluation.
4. **Not a fit:** generating answers, voice content, or anything that replaces the grounded planner. Jev returns decisions, not text, and the answer must still be grounded in quotes.

## Blockers and constraints in this codebase

- **Privacy and data flow.** Each probe sends the cited sentence (subject memoir text) to a third party. AGENTS.md invariant 7 forbids subject content in logs or telemetry, and the retention term is unknown. Real subject data must not go to Jev until the legal page is read and the owner approves. The synthetic fixtures are fine for evaluation.
- **Model-call rule.** AGENTS.md invariant 5: model calls go through `@posthumous/router`, with no tools and schema-validated output. A Jev call would need a router adapter and a schema, and it would count as a new provider.
- **Architecture record.** A new provider on the answer path needs an ADR in `docs/adr/`. No ADR has been written.
- **Free tier.** The Posthumous provider budget says free tier only. Jev is paid, though the probe cost was negligible. Confirm before any credit-consuming run.

## Decisions for the owner

1. Approve the shadow-mode experiment on synthetic fixtures only (no real subject text), scored offline.
2. Keep real subject text out of Jev until the legal page is read and retention is acceptable.
3. Approve writing an ADR and a router adapter after shadow results, not before.

## Not verified

- Jev's retention and ZDR terms (legal page not read).
- Jev timeouts and retry behaviour in the SDKs.
- Calibration beyond the 139 citations of one run. Repeat runs are needed.
- Pricing: docs say $0.042 per million input tokens; third-party pages conflict.
