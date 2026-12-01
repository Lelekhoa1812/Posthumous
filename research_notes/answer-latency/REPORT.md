# Answer latency and grounding

Date: 1 December 2026. Production role maps are unchanged. The owner decides.

Raw rows are in `research_notes/answer-latency/raw/` (gitignored). The full matrix is `research_notes/answer-latency/measurements.md`. The bench is `packages/evaluation/src/bench/answer-models.ts`.

## Recommendation

Use `gemini-3.5-flash-lite` with `reasoning_effort` `minimal` for the plan and for entailment.

Keep sentence 1 on the existing path. Plan the answer. Run the cheap verifier. Speak the template. Skip the entailment model when the quote is exact.

Expected time to the first verified sentence, exact-quote path:

| Path | p50 | p95 |
| --- | ---: | ---: |
| Plan, code check, template. Query planner omitted. | 1353 ms | 2466 ms |
| Same path, plus the 400 ms query-planner cap. | 1753 ms | 2866 ms |

The text budget is a first verified chunk at p95 ≤ 3 s (`docs/research/ai-architecture.md` §3.3). Both rows sit inside that budget.

The voice budget is first audio at p50 ≤ 1.5 s and p95 ≤ 3.5 s. This bench did not measure speech synthesis. The 1753 ms row is already past 1.5 s before audio starts.

A paraphrase adds entailment. Add 638 ms at p50 and 821 ms at p95. The text p95 then misses 3 s. This plan model used an exact quote on every spoken plan (19 of 19). The paraphrase hop stays a reserve.

## Decision

**Which chain should plan a memorial answer?**

What is unclear:

- Four Gemini keys answered. This bench did not prove that those keys are on a paid billing account.
- The query planner and speech synthesis use architecture budgets. This bench did not time those stages.
- The plan p95 is 2076 ms. The plan stage budget is 900 ms. The end-to-end text budget still holds for an exact quote.

Where: the memorial turn, from the pack to the first verified sentence.

Recommended:

- `gemini-3.5-flash-lite` at minimal reasoning is the only plan inside the 3 s text budget.
- The cheap verifier passes 25 of 28 valid plans. All 9 unanswerable items abstain. All 19 spoken plans use an exact quote.
- A Gemini failure moves to NIM Lightning, then Bolt, then Super-VL.
- Entailment uses the same Flash-Lite model, and only for a paraphrase.

Options:

1. **Recommended.** Add three answer roles. Plan and verify use Flash-Lite minimal, then the NIM order above. Style for later sentences uses `gemini-3.5-flash` minimal. Sentence 1 stays a template. Consequence: the first sentence can meet the 3 s text budget, and unpaid Gemini terms can apply.
2. Keep ADR 0006. Ultra stays first. Consequence: this bench measured Ultra plan p50 2762 ms and p95 5420 ms, with 10 rate-limit responses in 30 attempts. The live smoke was p50 7772 ms and p95 15004 ms.
3. Speak the extractive sentence when the gate passes. Consequence: the gate passes on 10 of 30 questions, and 4 of those 10 sentences are wrong.
4. Verify the first streamed proposition before the plan ends. Consequence: that proposition arrives at p50 973 ms, against a full plan at p50 963 ms, and only 16 of 28 partial propositions verify.

## Plan, thinking off

Warm calls. The percentile uses calls that returned JSON. A timeout, a rate limit, or an HTTP error stays out of the percentile. Rate-limit counts are separate. Wilson 95% intervals are in parentheses. Abstain uses the 9 unanswerable items. Gold uses the answerable items.

| Model | TTFT p50 | Total p50 | Total p95 | Schema-valid | Verifier pass | Abstain correct | Exact quote | Gold quote | Rate limits | n |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| gemini-3.5-flash-lite | 840 | 963 | 2076 | 93% (79–98, n=30) | 89% (73–96, n=28) | 100% (70–100, n=9) | 100% (83–100, n=19) | 90% (71–97, n=21) | 0 | 30 |
| nvidia/nemotron-3-nano-omni-30b-a3b-reasoning | 1012 | 1020 | 3113 | 100% (89–100, n=30) | 83% (66–93, n=30) | 100% (70–100, n=9) | 81% (57–93, n=16) | 62% (41–79, n=21) | 0 | 30 |
| nvidia/nemotron-3.5-lightning-30b-a3b | 485 | 1208 | 3345 | 100% (89–100, n=30) | 80% (63–90, n=30) | 100% (70–100, n=9) | 91% (73–98, n=23) | 86% (65–95, n=21) | 0 | 30 |
| nvidia/nemotron-3.5-bolt-e4b | 469 | 1468 | 2776 | 100% (89–100, n=30) | 87% (70–95, n=30) | 100% (70–100, n=9) | 100% (85–100, n=21) | 90% (71–97, n=21) | 0 | 30 |
| gemini-3-flash-preview | 1442 | 1516 | 4653 | 93% (78–98, n=29) | 85% (68–94, n=27) | 100% (68–100, n=8) | 100% (82–100, n=17) | 76% (55–89, n=21) | 1 | 29 |
| gemini-3.1-flash-lite | 1548 | 1549 | 8850 | 60% (42–75, n=30) | 83% (61–94, n=18) | 78% (45–94, n=9) | 100% (74–100, n=11) | 52% (32–72, n=21) | 0 | 30 |
| nvidia/nemotron-3.5-super-vl-120b-a12b | 379 | 1567 | 3943 | 100% (89–100, n=30) | 83% (66–93, n=30) | 100% (70–100, n=9) | 100% (85–100, n=21) | 100% (85–100, n=21) | 0 | 30 |
| claude-sonnet-5-5 | 799 | 1718 | 4329 | 100% (89–100, n=30) | 87% (70–95, n=30) | 100% (70–100, n=9) | 100% (85–100, n=21) | 100% (85–100, n=21) | 0 | 30 |
| claude-opus-5-5 | 1220 | 1938 | 4429 | 100% (89–100, n=30) | 87% (70–95, n=30) | 100% (70–100, n=9) | 100% (85–100, n=21) | 100% (85–100, n=21) | 0 | 30 |
| claude-haiku-5-5 | 1827 | 1993 | 3992 | 100% (89–100, n=30) | 87% (70–95, n=30) | 100% (70–100, n=9) | 100% (85–100, n=21) | 95% (77–99, n=21) | 0 | 30 |
| claude-fable-5-2 | 1750 | 2601 | 10500 | 97% (83–99, n=30) | 100% (88–100, n=29) | 100% (70–100, n=9) | 100% (84–100, n=20) | 95% (77–99, n=21) | 0 | 30 |
| nvidia/nemotron-3-ultra-550b-a55b | 2753 | 2762 | 5420 | 100% (84–100, n=20) | 85% (64–95, n=20) | 100% (51–100, n=4) | 100% (80–100, n=15) | 94% (72–99, n=16) | 10 | 20 |
| poolside/laguna-xs-2.1 | 523 | 2838 | 7222 | 97% (83–99, n=30) | 86% (69–95, n=29) | 89% (57–98, n=9) | 100% (85–100, n=21) | 95% (77–99, n=21) | 0 | 30 |
| gemini-3.5-flash | 11082 | 11084 | 16689 | 53% (36–70, n=30) | 81% (57–93, n=16) | 44% (19–73, n=9) | 100% (70–100, n=9) | 38% (21–59, n=21) | 0 | 30 |

Fallback order for the plan: Flash-Lite, then Lightning, then Bolt, then Super-VL.

Nano matches the speed and misses the gold quote (13 of 21). Sonnet, Opus, and Haiku hit every gold quote and miss the time budget. Ultra is the current first model. Its finished plans are sound. Its rate limits and its tail miss the budget.

The first Flash-Lite plan attempt was HTTP 401 from a retired key. The first successful plan was 5665 ms. Later warm calls give the p50 of 963 ms. There is no cold percentile for that model.

## Entailment, thinking off

Verifier pass means the true quote is entailed and the altered quote is not.

| Model | TTFT p50 | Total p50 | Total p95 | Schema-valid | Verifier pass | Rate limits | n |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| gemini-3.5-flash-lite | 632 | 638 | 821 | 100% (89–100, n=30) | 100% (89–100, n=30) | 0 | 30 |
| nvidia/nemotron-3-nano-omni-30b-a3b-reasoning | 634 | 645 | 1395 | 100% (89–100, n=30) | 17% (7–34, n=30) | 0 | 30 |
| nvidia/nemotron-3.5-super-vl-120b-a12b | 298 | 675 | 929 | 100% (89–100, n=30) | 100% (89–100, n=30) | 0 | 30 |
| nvidia/nemotron-3.5-lightning-30b-a3b | 454 | 773 | 1216 | 100% (89–100, n=30) | 97% (83–99, n=30) | 0 | 30 |
| poolside/laguna-xs-2.1 | 466 | 857 | 1633 | 100% (89–100, n=30) | 100% (89–100, n=30) | 0 | 30 |
| claude-sonnet-5-5 | 617 | 1026 | 1891 | 100% (89–100, n=30) | 100% (89–100, n=30) | 0 | 30 |
| nvidia/nemotron-3.5-bolt-e4b | 444 | 1027 | 1107 | 100% (89–100, n=30) | 97% (83–99, n=30) | 0 | 30 |
| claude-haiku-5-5 | 722 | 1064 | 2331 | 100% (89–100, n=30) | 97% (83–99, n=30) | 0 | 30 |
| claude-opus-5-5 | 630 | 1076 | 2117 | 100% (89–100, n=30) | 97% (83–99, n=30) | 0 | 30 |
| claude-fable-5-2 | 605 | 1133 | 2516 | 100% (89–100, n=30) | 97% (83–99, n=30) | 0 | 30 |
| gemini-3-flash-preview | 1100 | 1151 | 1593 | 92% (76–98, n=26) | 100% (86–100, n=24) | 4 | 26 |
| gemini-3.1-flash-lite | 1388 | 1427 | 8493 | 77% (59–88, n=30) | 100% (86–100, n=23) | 0 | 30 |
| gemini-3.5-flash | 1647 | 1710 | 8482 | 47% (30–64, n=30) | 100% (78–100, n=14) | 0 | 30 |
| nvidia/nemotron-3-ultra-550b-a55b | 2264 | 2269 | 4491 | 100% (82–100, n=17) | 100% (82–100, n=17) | 13 | 17 |

Fallback order: Flash-Lite, then Super-VL, then Lightning, then Laguna.

The stage cap in §3.3 is 500 ms. Flash-Lite p50 is 638 ms and p95 is 821 ms. The exact-quote path skips this call. Nano is fast and wrong (5 of 30).

## Entailment, thinking on

| Model | TTFT p50 | Total p50 | Total p95 | Schema-valid | Verifier pass | Rate limits | n |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| gemini-3.5-flash-lite | 738 | 758 | 944 | 100% (89–100, n=30) | 100% (89–100, n=30) | 0 | 30 |
| poolside/laguna-xs-2.1 | 372 | 838 | 2371 | 100% (89–100, n=30) | 100% (89–100, n=30) | 0 | 30 |
| nvidia/nemotron-3-ultra-550b-a55b | 6438 | 6579 | 9662 | 80% (55–93, n=15) | 100% (76–100, n=12) | 11 | 15 |

Flash-Lite thinking on uses the model default. That default is already `minimal`. The on and off rows are the same control. Laguna thinking on keeps a perfect judgement and worsens p95 (2371 ms against 1633 ms). Ultra thinking on is slower (p50 6579 ms) and still rate-limits. Lightning thinking on returned no usable JSON in 30 attempts.

## Style

Sentence 1 stays a template (§3.2). These rows are for later sentences. Verifier pass means `driftReasons` is empty. The style prompt requires the quote to stay character for character.

### Thinking off

| Model | TTFT p50 | Total p50 | Total p95 | Schema-valid | Verifier pass | Exact quote | Rate limits | n |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| nvidia/nemotron-3.5-super-vl-120b-a12b | 269 | 741 | 1593 | 100% (89–100, n=30) | 3% (1–17, n=30) | 30% (17–48, n=30) | 0 | 30 |
| gemini-3.5-flash-lite | 697 | 786 | 1434 | 92% (76–98, n=26) | 17% (7–36, n=24) | 50% (31–69, n=24) | 4 | 26 |
| nvidia/nemotron-3.5-lightning-30b-a3b | 459 | 807 | 1662 | 100% (89–100, n=30) | 13% (5–30, n=30) | 33% (19–51, n=30) | 0 | 30 |
| nvidia/nemotron-3-nano-omni-30b-a3b-reasoning | 830 | 842 | 1305 | 100% (89–100, n=30) | 13% (5–30, n=30) | 27% (14–44, n=30) | 0 | 30 |
| nvidia/nemotron-3.5-bolt-e4b | 453 | 852 | 1036 | 100% (89–100, n=30) | 0% (0–11, n=30) | 3% (1–17, n=30) | 0 | 30 |
| poolside/laguna-xs-2.1 | 398 | 931 | 1623 | 97% (83–99, n=30) | 17% (8–35, n=29) | 34% (20–53, n=29) | 0 | 30 |
| gemini-3.5-flash | 947 | 1076 | 1699 | 82% (64–92, n=28) | 61% (41–78, n=23) | 96% (79–99, n=23) | 2 | 28 |
| claude-haiku-5-5 | 3024 | 3190 | 3971 | 87% (70–95, n=30) | 4% (1–19, n=26) | 23% (11–42, n=26) | 0 | 30 |
| claude-sonnet-5-5 | 3161 | 3592 | 5330 | 100% (89–100, n=30) | 3% (1–17, n=30) | 20% (10–37, n=30) | 0 | 30 |
| claude-opus-5-5 | 3938 | 4294 | 5678 | 100% (89–100, n=30) | 10% (3–26, n=30) | 13% (5–30, n=30) | 0 | 30 |

### Thinking on

| Model | TTFT p50 | Total p50 | Total p95 | Schema-valid | Verifier pass | Exact quote | Rate limits | n |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| gemini-3.5-flash-lite | 641 | 737 | 959 | 100% (89–100, n=30) | 17% (7–34, n=30) | 43% (27–61, n=30) | 0 | 30 |
| poolside/laguna-xs-2.1 | 388 | 1057 | 1992 | 100% (89–100, n=30) | 10% (3–26, n=30) | 23% (12–41, n=30) | 0 | 30 |

Style fallback order, later sentences only: `gemini-3.5-flash` minimal, then Flash-Lite minimal. Drift still discards the styled line and keeps the template. No measured style call is under 400 ms.

## Pipeline shapes

Fixed milliseconds come from §3.3. They are budgets, not new measurements. Authorize 80, safety rules 20, retrieve 180, code verify 30, template and commit 80. The query planner cap of 400 ms is shown as its own row above.

**Plan, then verify.** This is the shape to ship. Flash-Lite numbers are in the recommendation table.

**Extractive-first.** The gate uses subject-authored sentences only. The top lexical sentence must match the top cosine sentence. Lexical overlap must be at least 0.2. Cosine must be at least 0.35. The cosine margin must be at least 0.02. Passage vectors are embedded once. The query embed is on the path.

| Result | Value |
| --- | --- |
| Gate pass | 33% (19–51, n=30) |
| Relevant given a pass | 60% (31–83, n=10) |
| Wrong sentence given a pass | 40% (17–69, n=10) |
| Query embed p50 / p95 | 321 ms / 464 ms |
| First sentence p50 / p95, planner omitted | 711 ms / 854 ms |

One wrong pass is an unanswerable question. The shape is fast. The wrong-sentence rate blocks it.

**Streamed plan.** The bench slices the first JSON object out of the stream and runs `verifyPlan` on that object.

| Model | First proposition p50 | Partial object verified | Full plan p50 |
| --- | ---: | ---: | ---: |
| gemini-3.5-flash-lite | 973 | 57% (39–73, n=28) | 963 |
| nvidia/nemotron-3.5-lightning-30b-a3b | 1140 | 63% (46–78, n=30) | 1208 |
| nvidia/nemotron-3.5-super-vl-120b-a12b | 1235 | 57% (39–73, n=30) | 1567 |

§3.3 already says the handler must wait for the full plan. These rows agree. The first object is not earlier than the full plan for Flash-Lite.

## Proposed ADR 0006 change

Apply this only after the owner accepts it. `claim_extraction` and `title` stay on `slm`. `slm` and `llm` stay in the file for those other tasks.

```typescript
answer_plan: {
  thinking: false,
  maxOutputTokens: 16_384,
  legs: [
    { provider: "gemini", chain: ["gemini-3.5-flash-lite"] },
    { provider: "nim", chain: [
      "nvidia/nemotron-3.5-lightning-30b-a3b",
      "nvidia/nemotron-3.5-bolt-e4b",
      "nvidia/nemotron-3.5-super-vl-120b-a12b",
    ] },
  ],
},
answer_verify: {
  thinking: false,
  maxOutputTokens: 16_384,
  legs: [
    { provider: "gemini", chain: ["gemini-3.5-flash-lite"] },
    { provider: "nim", chain: [
      "nvidia/nemotron-3.5-super-vl-120b-a12b",
      "nvidia/nemotron-3.5-lightning-30b-a3b",
      "poolside/laguna-xs-2.1",
    ] },
  ],
},
answer_style: {
  thinking: false,
  maxOutputTokens: 16_384,
  legs: [
    { provider: "gemini", chain: ["gemini-3.5-flash", "gemini-3.5-flash-lite"] },
    { provider: "nim", chain: ["nvidia/nemotron-3.5-super-vl-120b-a12b"] },
  ],
},
```

Task map:

- `answer_planning` → `answer_plan`
- `claim_verification` → `answer_verify`
- `style_composition` → `answer_style`

Gemini calls for these three roles send `reasoning_effort: "minimal"`. NIM calls keep `enable_thinking: false` and do not send `reasoning_effort`.

The router can already target one model. `complete({ provider, chain, thinking })` does that. Role plans do not set `reasoningEffort` today. The bench added that field. A role that omits it leaves Gemini on the model default. Flash-Lite’s default is already `minimal`. `gemini-3.5-flash` needs the explicit `minimal` value, because the style sample used that value.

Remove these ids from the three answer roles: `nvidia/nemotron-3-ultra-550b-a55b`, `z-ai/glm-5.3-flash`, `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning`, and the OpenRouter `:free` leg.

## Risks

- Unpaid Gemini quota may use prompts and responses to improve products. A human reviewer may read them after the account, the key, and the project are disconnected. Paid Gemini quota does not use prompts to improve products. This bench did not classify the four working keys as paid or unpaid. https://ai.google.dev/gemini-api/docs/terms
- Before real subjects, ADR 0006 already requires a paid no-retention contract. `activation.real_subjects` stays off.
- OpenRouter free models: under 10 purchased credits, the cap is 20 requests per minute and 50 requests per day. At the end of this run, six keys had used 70 requests and had 230 requests left. https://openrouter.ai/docs/api/reference/limits
- On OpenRouter, the NVIDIA route may train on prompts, and the retention period is unknown. Google AI Studio on OpenRouter retains prompts for 55 days and does not train. https://openrouter.ai/docs/guides/privacy/provider-logging
- Direct NIM calls are the API catalogue trial. ADR 0006 R-06 already accepts trial retention. The live catalogue is `GET https://integrate.api.nvidia.com/v1/models` (30 ids on this date). The docs list is broader and older: https://docs.api.nvidia.com/nim/reference/llm-apis
- Gemini 2.5 Flash is deprecated. From 1 December 2026 the docs say `gemini-2.5-flash` routes to `gemini-3.5-flash-lite`. These keys returned HTTP 404 for `gemini-2.5-flash` and `gemini-2.5-flash-lite`. https://aistudio.google.com/docs/models/gemini-2.5-flash
- Gemini 3 and Gemini 4 cannot set reasoning fully off. `minimal` is the low setting. `none` disables thinking for Gemini 2.5 only. https://ai.google.dev/gemini-api/docs/openai and https://ai.google.dev/gemini-api/docs/thinking
- Model ids churn. `gemini-3.6-flash` returned one valid plan at 8986 ms and stopped. `gemini-3.7-flash` returned HTTP 400. `gemini-3.8-flash` hit a retired key on its only attempt.
- The catalogue lists `google/gemma-3-4b-it` and `google/gemma-3-12b-it`. Chat completions returned HTTP 404. `mistralai/mistral-large-4-1t-a52b`, `moonshotai/kimi-k3.1-pro`, and `stepfun-ai/step-5-preview` hit the 18 s plan deadline.
- GLM Flash hit the 18 s deadline on every plan attempt in the sample. OpenRouter `nvidia/nemotron-3.5-lightning:free` and `liquid/lfm-3-1.7b:free` returned no valid plan. Gemma 4 free ids returned 429.
- One dispatch makes schema-valid harsher than production. Production may repair a schema twice. NIM and Gemini also force temperature 0.2.

## Method

- Calls go through `@posthumous/router` with a schema and no tools. One HTTP dispatch. `rateWaitLimitMs` is 0.
- Prompts and schemas are the answer package assets: `PLANNER_PROMPT`, `ENTAILMENT_PROMPT`, `STYLE_PROMPT`, and the user-text builders. Those builders are not on the package export. The bench imports `packages/answer/src/prompts`.
- Evidence packs come from the committed fixtures, including `packages/evaluation/fixtures/public-record/borman/qas.jsonl`. The live retrieval adapter is unwired, so the Neon test branch was not queried. Every gold quote is an exact substring of its pack. The set has 30 items: English and Vietnamese answerable, unanswerable, and contradiction items, plus Borman public-record items.
- Deadlines: plan 18 s, entailment 10 s, style 8 s. Output caps: 1400, 800, and 800 tokens.
- Thinking off for Gemini sends `reasoning_effort` `minimal`. Thinking off for NIM sets `enable_thinking` false.
- Warm means every call after question index 0. Cold n is one. A key error at index 0 is not a cold model time.
- OpenAI returned HTTP 401 on the model list, so OpenAI is out. No xAI key is set, so Grok is out. Claude is opt-in in ADR 0006 and was measured. It is not in the proposed default chain.
