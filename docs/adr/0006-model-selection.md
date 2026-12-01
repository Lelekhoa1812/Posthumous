# ADR 0006: Model selection and provider posture

Status: accepted (owner decision, 2026-12-01). Evidence: `docs/research/provider-probe.md` (live probe of every key).

## Decision

| Need | Choice | Fallback |
|---|---|---|
| Chat roles | Prophet role plans, inherited directly (`packages/router/src/roles.ts`): `slm` thinking off, 16k output; `llm` thinking on, 32k output | NIM chain → OpenRouter `:free` Nemotron → Gemini Flash / Flash-Lite |
| Task mapping | claim extraction, answer planning, titles → `slm`; claim verification, style composition → `llm` | — |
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

## Consequences

- Model calls stay behind `@posthumous/router` with no tools and schema validation (invariant 5).
- Role failover happens only on `NotConfigured`, `Exhausted` or `SchemaViolation`, never on programming errors.
- The free catalogue churns weekly: rerun `pnpm probe:providers` before each release and update this ADR.
