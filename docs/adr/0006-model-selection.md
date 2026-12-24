# ADR 0006: Model selection and provider posture

Status: accepted (owner decision, 2026-12-01). Evidence: `docs/research/provider-probe.md` (live probe of every key).

## Decision

| Need | Choice | Fallback |
|---|---|---|
| Chat roles | Prophet role plans, inherited directly (`packages/router/src/roles.ts`): `slm` thinking off, 16k output; `llm` thinking on, 32k output | NIM chain → OpenRouter `:free` Nemotron → Gemini Flash / Flash-Lite |
| Task mapping | claim extraction, titles → `slm`; answer planning, claim verification, style composition → answer roles (amendment below) | — |
| Embeddings | Two registered candidates, both 2048 dimensions (migration 0016): NIM `nvidia/nemotron-3.5-embed-1b` (native 2048) and `nvidia/nemotron-3.5-embed-8b` with `dimensions: 2048` (native 4096). Retrieval evaluation (Recall@10 on the fictional and public-record suites) picks the active model; 8b is the build default until then | None. One model per index; an outage queues embedding work instead of switching spaces |
| Rerank | NIM `nvidia/nemotron-3.5-rerank-8b`, offline comparison only: 2.5 s per call (probe 2026-12-01) does not fit the 3 s first-sentence budget | Skip rerank (FTS + vector fusion order) |
| Speech-to-text | Superseded by ADR 0007: ElevenLabs `scribe_v2` through the six-key pool | None; Gemini credit stays reserved for model calls |
| OCR / image text | NIM `nvidia/nemotron-3.5-super-vl-120b-a12b` | Gemini Flash |
| Generic narration (not the subject's voice) | Gemini `gemini-2.5-flash-preview-tts` | Text only |

- Claude stays in the catalogue as an opt-in provider, as in Prophet; it is not in any default plan.
- Matilda, FreeRouter and DeepSeek are removed from the router. Third-party gateways have unknown data handling; the DeepSeek key is invalid.
- Vector index: 2048 dimensions exceeds the pgvector HNSW limit for `vector` (2000), so the per-model index casts to `halfvec(2048)`.

## Provider posture

The owner chose to allow free tiers for all content. Free tiers (NIM API catalogue trial, OpenRouter `:free`, Gemini free tier) may log prompts or use them for product improvement.

- Accepted residual risk R-06: subject content sent to a free-tier provider may be retained by that provider.
- The staging pilot holds only the fictional fixture subject, so no real person's data is exposed today.
- Before real subjects: move each role to a paid, no-retention contract and record it here. The `activation.real_subjects` flag stays off until then.

## Amendment 2026-12-01: answer roles

Owner decision: use NIM and Gemini together for the answer path. Both providers may read prompts while only test memorials exist. Evidence: `research_notes/answer-latency/REPORT.md` (30 items per model, Wilson intervals).

| Task | Role | First leg | Second leg | Hedge |
|---|---|---|---|---|
| Answer planning | `answer_plan` | Gemini `gemini-3.5-flash-lite`, reasoning `minimal` | NIM Lightning 30B → Bolt E4B → Super VL 120B | 1,000 ms |
| Claim verification (entailment) | `answer_verify` | Gemini `gemini-3.5-flash-lite`, reasoning `minimal` | NIM Super VL 120B → Lightning 30B → Laguna XS 2.1 | 700 ms |
| Style composition | `answer_style` | Gemini `gemini-3.5-flash` → `gemini-3.5-flash-lite`, reasoning `minimal` | NIM Super VL 120B | none |

- Hedge: when the first leg has not answered by the hedge time, the second leg starts too. The first valid reply wins, and the router cancels the other call. A first-leg failover starts the second leg at once.
- Style has no hedge. A race takes the first reply, and NIM style lines pass the drift check in only 0–13% of bench items.
- Stage caps: plan 2,200 ms (was 900 ms), entailment 900 ms (was 500 ms; raised to 1,500 ms by the owner on 2026-12-24, because the backup model often needs about 1.2 s). The first verified chunk stays inside the 3 s text budget on the exact-quote path.
- A caller cancel (stage deadline, barge-in, hedge loser) no longer cools the key or demotes the model.
- Claim extraction and titles stay on `slm`. The judge in the evaluation harness stays on `llm`.
- Live smoke at production caps, 1,000 ms hedge (3 runs, 36 turns): plan p50 1.08–1.29 s, p95 1.66–2.20 s. 4 of 36 plans hit the cap and abstained. That rate is an open defect.

## Consequences

- Model calls stay behind `@posthumous/router` with no tools and schema validation (invariant 5).
- Role failover happens only on `NotConfigured`, `Exhausted` or `SchemaViolation`, never on programming errors.
- The free catalogue churns weekly: rerun `pnpm probe:providers` before each release and update this ADR.
