# Low-cost multi-hop and multi-part QA over a retrieval corpus (2022-2026)

Scope: techniques that let a system answer "Who was the 2009 card written for, and when was that person born?" when hop 1 finds a name and the birth line is only reachable by searching that name. The emphasis is on measured gain, extra model calls, retrieval rounds, latency, small or open-weight models, and whether the method needs model tool calling. The target system forbids tools on model calls, so code must orchestrate any second hop from schema-validated model output.

Notation: EM = exact match, Acc = answer-contains-gold accuracy, F1 = token F1. "Preprint" means arXiv only, with no peer-reviewed venue listed on the arXiv page when checked on 2026-12-11.

## Q1. Method comparison: gains, model calls, retrieval rounds, latency

### Takeaway
On public benchmarks, iterative retrieval (IRCoT-style) is the most reliable accuracy gain over single-shot RAG, including with a 3B model. It costs about 3-9x the latency of single-step RAG, with 3-6 retrieval rounds. The cheap alternatives that recover most of the gain at close to single-call cost are:
- a small classifier that routes only complex questions to the iterative path (Adaptive-RAG);
- small non-LLM models that write the next-hop query (EfficientRAG, 1 LLM call, 3.6 s against 9.7-27.5 s);
- entity-graph retrieval in a single step (HippoRAG, 6-13x faster than IRCoT).

RL-trained search agents (Search-R1, R1-Searcher, ReSearch, s3) give the largest gains for 3-7B models. They depend on the model emitting search actions mid-generation and on fine-tuning.

### Cited Findings

**Baseline evidence that multi-step retrieval matters**
- On FRAMES (824 questions), Gemini-Pro-1.5 scores 0.408 with no retrieval, 0.474 with BM25 over 4 docs, and 0.729 with oracle (all gold) articles. Gemini-Flash-1.5 moves from 0.263 to 0.315 to 0.665 over the same settings — [FRAMES, Krishna et al., NAACL 2025](https://arxiv.org/html/2409.12941)
- The FRAMES multi-step pipeline makes 5 retrieval iterations of 5 generated queries each, then 1 answering call (6 inference calls in all). It reaches 0.66 with Gemini-Pro-1.5, close to the 0.729 oracle. This gain was measured with a large proprietary model only — [FRAMES](https://arxiv.org/html/2409.12941)
- FRAMES reports small models only without retrieval: Llama3.2-3B 0.115, Qwen2.5-3B 0.095, Gemma2-27B 0.308. It gives no retrieval numbers for them because of their short context windows — [FRAMES](https://arxiv.org/html/2409.12941)
- Self-Ask found that the "compositionality gap" (single-hop accuracy improving faster than multi-hop with scale) does not shrink with GPT-3 model size. Asking explicit follow-up questions narrows it, and answering those follow-ups with a search engine improves accuracy further. Measured on the GPT-3 family only. Findings of EMNLP 2023 — [Press et al.](https://arxiv.org/abs/2210.03350)

**IRCoT (interleaving retrieval with chain-of-thought)**
- IRCoT retrieves after each CoT sentence, using that sentence as the query. Compared with one-step retrieve-and-read, it improves retrieval by up to 21 points and downstream QA by up to 15 points on HotpotQA, 2WikiMultihopQA, MuSiQue and IIRC. It also gives substantial gains with Flan-T5-large without training. ACL 2023 — [Trivedi et al.](https://arxiv.org/abs/2212.10509)
- Cost as measured in the Adaptive-RAG paper (FLAN-T5-XL 3B reader), with time relative to single-step RAG = 1.00:

  | Dataset | Single-step Acc | IRCoT Acc | IRCoT retrieval steps | IRCoT relative time |
  |---|---|---|---|---|
  | MuSiQue | 15.2 | 25.8 | 3.60 | 7.58x |
  | HotpotQA | 36.4 | 47.0 | 5.53 | 9.38x |
  | 2Wiki | 42.8 | 55.4 | 4.17 | 7.37x |

  — [Adaptive-RAG, NAACL 2024](https://arxiv.org/html/2403.14403v2)
- With GPT-3.5 as the reader, IRCoT takes 2.73-3.41 steps at 3.18-3.61x single-step time. Acc moves 45.6 → 52.2 on HotpotQA, 52.6 → 62.4 on 2Wiki and 23.6 → 31.6 on MuSiQue — [Adaptive-RAG](https://arxiv.org/html/2403.14403v2)
- **Conflicting result.** In the Search-R1 paper's prompted setting (Qwen2.5-7B, E5 retriever, top-3 passages), IRCoT scored *below* plain RAG on HotpotQA (0.133 vs 0.299 EM) and 2Wiki (0.149 vs 0.235 EM). It scored above RAG on MuSiQue (0.072 vs 0.058) and Bamboogle (0.224 vs 0.208). This suggests that prompted IRCoT with an untuned 7B instruct model can go wrong — [Search-R1](https://arxiv.org/html/2503.09516v5)
- In the s3 paper, IRCoT-7B and IRCoT-14B improve on naive RAG with a Qwen2.5-7B generator: HotpotQA 46.6 → 50.9/52.5 and 2Wiki 40.1 → 48.7/47.4 (generation accuracy) — [s3, EMNLP 2025](https://arxiv.org/html/2505.14146v2)

**Adaptive-RAG (complexity-classifier routing)**
- A T5 classifier (60M/223M/770M; 770M in the main results) labels each query as needing no retrieval, a single step, or multi-step (IRCoT). QA F1 is almost identical across classifier sizes (45.83 / 45.97 / 46.94). Classifier accuracy is only about 53-55% — [Adaptive-RAG](https://arxiv.org/html/2403.14403v2)
- FLAN-T5-XL results:

  | Dataset | Adaptive-RAG Acc | Steps | Relative time | IRCoT Acc |
  |---|---|---|---|---|
  | MuSiQue | 26.0 | 3.22 | 6.61x | 25.8 |
  | HotpotQA | 44.4 | 3.55 | 5.99x | 47.0 |
  | 2Wiki | 46.4 | 2.63 | 4.68x | 55.4 |

  — [Adaptive-RAG](https://arxiv.org/html/2403.14403v2)
- GPT-3.5 results: HotpotQA Acc 47.0 at 0.93 steps and 1.48x time, against IRCoT's 52.2 at 3.18x. 2Wiki Acc 56.8 at 2.23x, against IRCoT's 62.4 at 3.35x — [Adaptive-RAG](https://arxiv.org/html/2403.14403v2)
- **Failure mode.** Misrouting a genuinely multi-hop question to single-step loses most of the multi-hop gain. On 2Wiki with FLAN-T5-XL the drop is 9 Acc points against always running IRCoT — [Adaptive-RAG](https://arxiv.org/html/2403.14403v2)

**Self-RAG and simple adaptive retrieval**
- In the Adaptive-RAG comparison, Self-RAG (a reflection-token-trained Llama-2) scored *below* single-step RAG on all multi-hop sets (for example HotpotQA Acc 29.6 against 36.4 single-step). The authors flag it as not directly comparable because it uses a different base model. Simple "Adaptive Retrieval" (retrieve or not) also underperformed single-step on multi-hop — [Adaptive-RAG](https://arxiv.org/html/2403.14403v2); Self-RAG itself is ICLR 2024 — [Asai et al.](https://arxiv.org/abs/2310.11511)

**EfficientRAG (small-model next-hop query generation, no LLM call per hop)**
- Two DeBERTa-v3-large (304M) components, a Labeler and a Filter, tag the useful tokens in retrieved chunks and build the next-hop query. They also decide when to stop. The LLM (Llama-3-8B-Instruct) is called only once, for the final answer. Preprint — [Zhuang et al.](https://arxiv.org/html/2408.04259v2)
- Latency on 200 MuSiQue samples:

  | Method | LLM calls | Iterations | Latency |
  |---|---|---|---|
  | EfficientRAG | 1.00 | 2.73 | 3.62 s |
  | Direct-RAG | 1 | – | 2.47 s |
  | Iter-RetGen (3 iterations) | 3 | – | 9.68 s |
  | SelfAsk | 7.18 | 3.59 | 27.47 s |

  — [EfficientRAG](https://arxiv.org/html/2408.04259v2)
- Recall with far fewer chunks: HotpotQA R 81.84 with 6.41 chunks, against Direct-R@10 at 70.52 with 10 chunks. 2Wiki R 84.08 with 3.69 chunks, against 61.58. MuSiQue is weaker: 49.51, below Direct-R@10's 50.86 — [EfficientRAG](https://arxiv.org/html/2408.04259v2)
- End-to-end Acc with Llama-3-8B: HotpotQA 57.86 (Direct-R 44.56, Iter-RetGen 59.29), 2Wiki 53.41 (SelfAsk 55.16), MuSiQue 20.00 (Iter-RetGen 26.28, SelfAsk 26.97) — [EfficientRAG](https://arxiv.org/html/2408.04259v2)
- **Failure modes.** It is weak on MuSiQue (harder, longer chains). The DeBERTa components need training data, which the authors synthesised with Llama-3-70B — [EfficientRAG](https://arxiv.org/html/2408.04259v2)

**Decomposition before retrieval (single decomposition call)**
- Ammann et al. use one LLM decomposition call (at most 5 sub-queries, original query kept), merge the retrieved pools, and rerank against the original question with bge-reranker-large. Preprint:
  - MultiHop-RAG retrieval: MRR@10 0.464 → 0.635, Hits@10 0.781 → 0.872.
  - HotpotQA dev answers (Qwen2.5-32B reader): F1 31.3 → 35.0, EM 25.4 → 28.1.
  - Retrieval latency: 0.03 s/query naive, 0.88 s with rerank only, 16.7 s for decomposition, 18.9 s for decomposition plus rerank.

  — [Question Decomposition for RAG](https://arxiv.org/html/2507.00355v1)
- **Reported failure modes.** Decomposition adds noise when the question is already specific. The sub-query count does not track the number of gold evidence passages. On HotpotQA, decomposition plus rerank had lower supporting-fact EM than rerank alone. Sub-queries are fixed up front and cannot use hop-1 evidence, so decomposition alone cannot produce "search for the name found in hop 1" — [Question Decomposition for RAG](https://arxiv.org/html/2507.00355v1)
- EfficientRAG's "Decompose-R" baseline (an LLM decomposes, then each sub-question is retrieved once) raised MuSiQue recall to 67.23 from 50.86, but needed about 20 chunks. End-to-end Acc rose only slightly: HotpotQA 46.31 against 44.56 and MuSiQue 19.53 against 17.12 — [EfficientRAG](https://arxiv.org/html/2408.04259v2)
- Collab-RAG fine-tunes a 3B decomposer for a black-box reader. It reports average gains of 1.8-14.2% over baselines on 5 multi-hop sets, and the 3B decomposer beats a frozen 32B LLM at decomposition. Preprint, "work in progress" — [Collab-RAG](https://arxiv.org/abs/2504.04915)

**Entity-linked / graph retrieval (HippoRAG)**
- HippoRAG builds an LLM-extracted knowledge graph at index time and runs Personalized PageRank from the entities in the query. The single-step version matches or beats iterative IRCoT, is 10-30x cheaper and 6-13x faster, and adds further gains when combined with IRCoT. It reports up to 20% gains on multi-hop QA. NeurIPS 2024 — [Gutiérrez et al.](https://arxiv.org/abs/2405.14831)
- HippoRAG 2 (ICML 2025) reports +7% on associative-memory tasks over a state-of-the-art embedding model — [HippoRAG 2](https://arxiv.org/abs/2502.14802)

**RL-trained search agents (2025)**
- Search-R1 (Qwen2.5, E5 over a 2018 Wikipedia dump, top-3 passages, at most 4 search actions), EM:

  | Model | HotpotQA | 2Wiki | MuSiQue |
  |---|---|---|---|
  | 7B base, RAG | 0.299 | 0.235 | 0.058 |
  | 7B base, Search-R1 | 0.433 | 0.382 | 0.196 |
  | 3B instruct, RAG | 0.255 | 0.226 | 0.047 |
  | 3B instruct, Search-R1 | 0.324 | 0.319 | 0.103 |

  The paper reports no inference latency or average search-call counts. Preprint — [Search-R1](https://arxiv.org/html/2503.09516v5)
- s3 trains only a Qwen2.5-7B "searcher" with PPO on 2.4k examples, using a "Gain Beyond RAG" reward, and leaves the generator frozen (Qwen2.5-7B/14B or Claude-3-Haiku). With a Qwen2.5-7B generator:

  | Method | HotpotQA | 2Wiki | MuSiQue |
  |---|---|---|---|
  | Naive RAG (E5) | 46.6 | 40.1 | 13.0 |
  | s3 | 59.0 | 51.6 | 23.9 |
  | Search-R1-7B (170k examples) | 58.6 | 50.8 | 27.6 |

  It uses 3-4 search turns. Training takes about 114 min against about 3,780 min for Search-R1. No per-query inference latency is reported. EMNLP 2025 — [s3](https://arxiv.org/html/2505.14146v2)
- R1-Searcher (preprint) and ReSearch (NeurIPS 2025, Qwen2.5-7B/32B) also train models with RL to invoke search during reasoning. Their abstract pages give no numbers. R1-Searcher claims it beats GPT-4o-mini RAG — [R1-Searcher](https://arxiv.org/abs/2503.05592); [ReSearch](https://arxiv.org/abs/2503.19470)

**Other iterative methods**
- FLARE generates the next sentence tentatively, uses it as a query, and regenerates when it contains low-confidence tokens. It was evaluated on 4 long-form generation tasks. EMNLP 2023 — [Jiang et al.](https://arxiv.org/abs/2305.06983)
- HopRAG uses graph traversal with an LLM in the loop. The authors say most retrieval latency comes from LLM inference during traversal, and that a local Qwen2.5-1.5B traversal model performs competitively. Preprint — [HopRAG](https://arxiv.org/html/2502.12442v2)
- TSSS ("Think Straight, Stop Smart", preprint, NeurIPS 2025 workshop per search snippet) uses template reasoning with KV-cache and a retriever-based terminator. I could not extract its figures — [TSSS](https://arxiv.org/abs/2510.19171)

### Inferences
- For a corpus of a few hundred short segments, retrieval itself is nearly free (milliseconds). Each extra LLM call dominates latency, so methods should be ranked by the number of LLM calls, not by the number of retrieval rounds. EfficientRAG's table shows the same pattern: 2.73 retrieval iterations cost about 1.2 s more than single-step, while SelfAsk's 7 LLM calls cost about 25 s more.
- The archetypal failure ("hop 1 yields a name; hop 2 needs a search on that name") is the pattern that HippoRAG, EfficientRAG and IRCoT each solve differently:
  - HippoRAG uses graph propagation over entities extracted at index time.
  - EfficientRAG uses a small tagger to build the next query.
  - IRCoT has the LLM reason a step, and code retrieves using that step as the query.

  Up-front decomposition cannot solve this pattern, because the hop-2 query depends on hop-1 evidence.
- Benchmarks disagree on how well prompted IRCoT works with untuned 7B instruct models (Search-R1 table against the s3 and Adaptive-RAG tables). Treat the multi-call LLM loop as risky for small models unless measured on the target data.

### Gaps
- Exact per-method numbers for Least-to-Most ([2205.10625](https://arxiv.org/abs/2205.10625)), Decomposed Prompting ([2210.02406](https://arxiv.org/abs/2210.02406)), ReAct ([2210.03629](https://arxiv.org/abs/2210.03629)), CRAG ([2401.15884](https://arxiv.org/abs/2401.15884)), HyDE ([2212.10496](https://arxiv.org/abs/2212.10496)), Rewrite-Retrieve-Read ([2305.14283](https://arxiv.org/abs/2305.14283)) and DeepRetrieval ([2503.00223](https://arxiv.org/abs/2503.00223)) on HotpotQA, 2Wiki, MuSiQue and FRAMES were not extracted in this pass. Only the DeepRetrieval-BM25 figures inside the s3 table were verified (for example HotpotQA 54.5 against 50.2 naive RAG with a Claude-3-Haiku generator).
- LlamaIndex SubQuestionQueryEngine and LangChain MultiQuery/decomposition retrievers: I found no published benchmark numbers. They are engineering patterns (one LLM call to decompose, plus per-sub-question answer calls), not evaluated methods.
- The RL-agent papers do not report per-query latency. R1-Searcher and ReSearch figures were not extracted.
- None of these benchmarks resembles a few-hundred-segment personal archive. All use Wikipedia-scale corpora.

## Q2. Which methods need tool calling by the model?

### Takeaway
None of the classic methods (Self-Ask, IRCoT, FLARE, decomposition) needs a provider "tool call" API. They are prompt loops in which code stops generation, retrieves, and re-prompts. Each step can be one schema-validated call that returns `{next_query | answer}`, so code still orchestrates the hops. RL-trained agents (Search-R1, R1-Searcher, ReSearch, s3) learn to emit search actions inside one generation and need fine-tuned open weights, which a hosted free-tier API cannot provide. EfficientRAG, HippoRAG and Adaptive-RAG need no model-driven search at all.

### Cited Findings
- **Self-Ask.** The model asks and answers its own follow-up questions, and a search engine can answer those follow-ups. The loop is driven by the prompt format, not by a tool API — [Self-Ask](https://arxiv.org/abs/2210.03350)
- **IRCoT.** Each CoT step serves as the next retrieval query and the retrieved text conditions the next step. Code alternates generate-one-sentence and retrieve — [IRCoT](https://arxiv.org/abs/2212.10509)
- **FLARE.** The predicted next sentence becomes the query, and code triggers regeneration when tokens have low confidence. Token probabilities are needed, which some APIs do not expose — [FLARE](https://arxiv.org/abs/2305.06983)
- **Search-R1.** The model learns to issue one or more search queries mid-reasoning with real-time retrieval, up to 4 actions per question — [Search-R1](https://arxiv.org/abs/2503.09516); [settings](https://arxiv.org/html/2503.09516v5)
- **R1-Searcher and ReSearch.** The model "autonomously invokes" search within its reasoning, trained with RL — [R1-Searcher](https://arxiv.org/abs/2503.05592); [ReSearch](https://arxiv.org/abs/2503.19470)
- **s3.** A separate trained searcher model issues the queries while the generator stays frozen, and the generator can be a proprietary model — [s3](https://arxiv.org/html/2505.14146v2)
- **EfficientRAG.** Next-hop queries come from DeBERTa token labelling, with no LLM call per iteration — [EfficientRAG](https://arxiv.org/html/2408.04259v2)
- **HippoRAG.** Multi-hop happens in a single retrieval step through Personalized PageRank over an index-time graph — [HippoRAG](https://arxiv.org/abs/2405.14831)

### Inferences
- Under a "no tools, schema-validated output, code orchestrates" rule, the compliant designs are:
  - (a) An Adaptive-RAG-style router. The planner's schema output flags `needs_second_hop`.
  - (b) An IRCoT/Self-Ask loop where each call returns a JSON `{follow_up_query}` or `{final}` and code runs the retrieval. This costs one model call per hop.
  - (c) Model-free second hops (EfficientRAG-like taggers, entity-keyed lookups, graph PPR).
- RL-trained agents could be emulated with stop sequences on open weights only if the system self-hosts the fine-tuned model. They do not fit a hosted, no-tools router design.

### Gaps
- I found no paper that measures structured-output (JSON schema) variants of IRCoT or Self-Ask against free-text variants.

## Q3. Cheap heuristics: entity-keyed second retrieval and coverage checks

### Takeaway
The strongest published evidence for model-free second hops comes from entity-centred methods. HippoRAG (index-time entities plus PPR) beats iterative IRCoT at 6-13x less time. EfficientRAG shows that a 304M tagger can produce effective next-hop queries. Coverage or "is each part supported" checking appears in published systems only as trained components (EfficientRAG's Filter and stop label, CRAG's evaluator, Self-RAG's reflection tokens), not as a pure heuristic with its own benchmark.

### Cited Findings
- HippoRAG's single-step graph retrieval is comparable to or better than IRCoT, and 10-30x cheaper and 6-13x faster — [HippoRAG](https://arxiv.org/abs/2405.14831)
- EfficientRAG labels the useful tokens in retrieved chunks and decides whether to continue. Its next-hop queries reach 84.08 recall on 2Wiki with 3.69 chunks, against 61.58 for top-10 dense retrieval — [EfficientRAG](https://arxiv.org/html/2408.04259v2)
- Reranking the merged candidate pool against the original question with a cross-encoder adds 0.85 s/query, and gives better supporting-fact EM on HotpotQA than decomposition plus rerank — [Question Decomposition for RAG](https://arxiv.org/html/2507.00355v1)
- Retrieval-based termination (stop when the retriever finds nothing new) is proposed in TSSS, but no figures were extracted — [TSSS](https://arxiv.org/abs/2510.19171)
- Tiny-Critic RAG uses a LoRA-tuned small model for routing and evaluation. It reports accuracy comparable to GPT-4o-mini with roughly an order of magnitude less latency. Preprint, 2026 — [Tiny-Critic RAG](https://arxiv.org/html/2603.00846v1)

### Inferences
- For a few-hundred-segment archive, an index-time entity table (people, with aliases → segment IDs, built once at ingest with model calls) is effectively a minimal HippoRAG. At answer time, code can take the person names found in the hop-1 evidence lines, look up their segments (for example a "born" line), and add them to the candidate pool with no model call. This directly targets the "2009 card → recipient → birth year" failure.
- A per-part coverage check can reuse the existing planner or relevance call. The schema lists the question's parts, and code checks that each part has at least one cited supporting line. A part left uncovered triggers one code-run second retrieval, keyed on entities from the covered parts. This mirrors EfficientRAG's continue/stop label without a new model.

### Gaps
- I found no paper that benchmarks a pure lexical or entity-keyed second hop (no model at all) on HotpotQA, 2Wiki or MuSiQue as a standalone method.

## Q4. Small-model results (3B-30B, flash-class): decomposition against single-shot planning

### Takeaway
Small models gain clearly from iterative retrieval when the loop is well controlled. FLAN-T5-XL gains 10-13 Acc points with IRCoT, and RL-trained Qwen2.5-3B/7B gains 7-14 EM points. Prompted multi-call loops with untuned 7B instruct models can underperform plain RAG. The cheapest robust gains for small models come from moving hop control out of the LLM, through trained small taggers or decomposers, or through graph or entity retrieval. Flash-class large models gain most from better retrieval: FRAMES shows Gemini-Flash-1.5 at 0.315 with BM25 against 0.665 with oracle.

### Cited Findings
- FLAN-T5-XL (3B) with IRCoT against single-step:

  | Dataset | Single-step Acc | IRCoT Acc |
  |---|---|---|
  | MuSiQue | 15.2 | 25.8 |
  | HotpotQA | 36.4 | 47.0 |
  | 2Wiki | 42.8 | 55.4 |

  — [Adaptive-RAG](https://arxiv.org/html/2403.14403v2)
- Prompted IRCoT with Qwen2.5-7B was below plain RAG on HotpotQA and 2Wiki in the Search-R1 setup — [Search-R1](https://arxiv.org/html/2503.09516v5)
- Llama-3-8B results: SelfASK (7.18 LLM calls) reached 2Wiki Acc 55.16 but only 42.36 on HotpotQA, below Direct-RAG's 44.56. EfficientRAG (1 call) reached 57.86 on HotpotQA — [EfficientRAG](https://arxiv.org/html/2408.04259v2)
- A fine-tuned 3B decomposer outperforms a frozen 32B LLM at decomposition. Preprint — [Collab-RAG](https://arxiv.org/abs/2504.04915)
- A frozen 7B or 14B generator gains 12-14 accuracy points on HotpotQA when paired with a trained 7B searcher (s3) — [s3](https://arxiv.org/html/2505.14146v2)
- Gemini-Flash-1.5 on FRAMES: 0.263 with no retrieval, 0.315 with BM25 over 4 docs, 0.665 with oracle. Gemini-Pro-1.5 closes most of its gap with a 6-call multi-step pipeline (0.66) — [FRAMES](https://arxiv.org/html/2409.12941)

### Inferences
- For a flash-class hosted model under a latency budget, the evidence favours:
  - one planning call that also emits sub-parts and a `needs_second_hop` flag;
  - a code-run second retrieval keyed on entities from hop-1 evidence;
  - a reread of the merged pool.

  This costs at most one extra answering pass, compared with a free-text Self-Ask or IRCoT loop that costs one LLM call per hop.
- Decomposition-only gains on 7B-32B readers are modest: +3.7 F1 on HotpotQA with a 32B reader, at a latency cost of about 17 s. It cannot express the dependent second hop.

### Gaps
- I found no direct head-to-head study, at matched latency, of single-shot planning against multi-call decomposition for flash-class models (Gemini Flash, GLM Flash, Nemotron) on these benchmarks.
- I found no reported per-query latency for RL-trained 3-7B searchers at inference.
