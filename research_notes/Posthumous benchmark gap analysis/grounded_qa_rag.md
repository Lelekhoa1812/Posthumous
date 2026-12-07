# Grounded QA, Attribution, Abstention and Retrieval: Notes for Posthumous Benchmark Gap Analysis

Scope: public sources only, mostly 2023-2026. Sources were gathered by web search (snippets and abstracts, with few full-paper fetches), so numbers marked "snippet" should be re-checked against the primary paper before they are cited externally. Posthumous gates for reference: recall >= 0.90, abstention >= 0.95, coverage >= 0.80, citation precision >= 0.98, unsupported-claim rate < 0.01.

## 1. Attribution and citation evaluation

### Takeaway
The standard research framing is AIS (Attributable to Identified Sources): a citation is valid only if a judge says the cited passage entails the claim. Published automatic judges (NLI or fine-tuned LLM) are far from human-level, and the main source of disagreement is partial support. Posthumous should treat "valid but not gold" citations as a labelling problem, not only a precision problem.

### Cited Findings
- ALCE (Gao et al., EMNLP 2023) is the first automatic benchmark for citation quality. It has three datasets (ASQA, QAMPARI, ELI5), scores fluency with MAUVE, citation quality with an NLI model, and correctness per dataset. Authors report strong correlation with human judgement — [ALCE arXiv](https://arxiv.org/abs/2305.14627); [code](https://github.com/princeton-nlp/ALCE); [EMNLP paper](https://aclanthology.org/2023.emnlp-main.398).
- ALCE's NLI citation judge cannot detect "partial support", so it scores citation precision lower than human judges do; on ELI5 even the best models lack complete citation support about 50% of the time — [ALCE arXiv](https://arxiv.org/abs/2305.14627) (limitation stated in the paper's abstract/summary).
- AttributionBench (Li et al., Findings of ACL 2024) compiles existing attribution datasets into one benchmark. Fine-tuning on NLI-style data helped; zero-shot automatic attribution evaluation was challenging; even fine-tuned GPT-3.5 reached only about 80% macro-F1 under binary labels (snippet) — [arXiv 2402.15089](https://arxiv.org/abs/2402.15089); [ACL Anthology](https://aclanthology.org/2024.findings-acl.886); [dataset card](https://huggingface.co/datasets/osunlp/AttributionBench).
- FActScore (Min et al., 2023) scores long-form output by splitting it into atomic facts and checking each against a knowledge source; the metric is the share of supported facts. It measures precision only, not recall, so an abstaining or shorter system can score higher. Authors report an automatic estimator with under 2% error versus human scoring (snippet) — [arXiv 2305.14251](https://arxiv.org/abs/2305.14251); [pip package referenced in NeurIPS listing](https://nips.cc/virtual/2023/79626).
- RAGAS (Es et al., arXiv 2309.15217, v2 April 2025) defines reference-free faithfulness as the ratio of answer claims supported by the retrieved context to total claims (secondary summaries; exact formula not checked in the paper itself) — [RAGAS arXiv](https://arxiv.org/abs/2309.15217).
- Counter-evidence on reference-free metrics: GRAMMAR (arXiv 2404.19232) found reference-free evaluation not reliable in a preliminary study of 198 examples and argues for reference-based evaluation — [GRAMMAR](https://arxiv.org/pdf/2404.19232).

### Inferences
- Posthumous's citation precision (>= 0.98) is a strict target relative to published NLI-based judges. Its "valid but not gold" citations are structurally the same problem ALCE and AttributionBench describe: multiple passages can entail the same claim, and a single gold label undercounts them.
- Recommended scheme (inference from the above): label every citation as Supported / Partially supported / Not supported (AIS-style) and report precision separately for the Supported class and for Supported + Partially. Gold should be a set of acceptable evidence spans per claim, not a single id.
- FActScore-style atomic decomposition fits Posthumous's "every displayed claim cites evidence" rule and gives a per-claim unsupported rate that matches the < 0.01 gate.
- Pair the citation judge with a recall-side metric (claims covered by gold evidence), because FActScore-type precision alone rewards silence.

### Gaps
- No source found that directly quantifies how often "non-gold but valid" citations occur in practice or how to adjudicate them; this needs Posthumous's own double annotation.
- No head-to-head of NLI judge versus LLM judge on attribution for personal or biographical evidence was found.
- The 80% macro-F1 figure is for a binary setting and a specific dataset mix; it is not directly comparable to Posthumous's judge.

---

## 2. Abstention, unanswerable handling and selective prediction

### Takeaway
Abstention is measurably unsolved for reasoning-style models: AbstentionBench (NeurIPS 2025) reports that reasoning fine-tuning lowers abstention, and extra thinking budget tends to lower it further. Risk-coverage (AURC) is the right deployment metric, and recent work (2025-2026, mostly preprints) trains or calibrates confidence specifically for selective answering.

### Cited Findings
- AbstentionBench (Kirichenko et al., arXiv 2506.09038, NeurIPS 2025 D&B) covers 20 datasets and 6 abstention scenarios. Reasoning fine-tuning degrades abstention by about 24% on average; more thinking budget improves accuracy but generally worsens abstention; a careful system prompt helps in practice but does not fix the underlying gap — [arXiv](https://arxiv.org/abs/2506.09038); [NeurIPS poster](https://neurips.cc/virtual/2025/poster/121675); [code](https://github.com/facebookresearch/AbstentionBench); [dataset](https://huggingface.co/datasets/facebook/AbstentionBench).
- AbstentionBench judges abstention with Llama 3.1 8B Instruct and uses abstention recall as the primary metric, because models generally show high abstention precision — [arXiv](https://arxiv.org/abs/2506.09038).
- Entropy alone is insufficient for safe selective prediction (arXiv 2603.21172, 2026 preprint): strong AUROC does not guarantee reliable abstention at strict safety thresholds; recommends AURC and target calibration error as deployment metrics. Defines AURC as area under selective risk versus coverage, and E-AURC as excess over an oracle ranking (Geifman et al., 2019) — [arXiv 2603.21172](https://arxiv.org/pdf/2603.21172).
- Calibrating LLMs for Selective Prediction (SelectLLM, NeurIPS 2025) reports better abstention on TriviaQA, CommonsenseQA and MedConceptsQA while keeping accuracy high (abstract-level, not verified in full) — [NeurIPS 2025](https://neurips.cc/virtual/2025/loc/mexico-city/133203).
- UniCR (arXiv 2509.01455) combines a calibration head with conformal risk control and reports lower AURC and higher coverage at fixed risk than entropy thresholds (preprint) — [arXiv 2509.01455](https://arxiv.org/abs/2509.01455).
- "Aligning Language Models with Selective Prediction" (NeurIPS 2026 poster listing) uses RL with a selection reward targeting AURC (listed as a 2026 poster; treat as unreviewed) — [NeurIPS 2026](https://neurips.cc/virtual/2026/poster/148722).
- Calibrated-trust fusion study (arXiv 2608.14617, 2026 preprint) shows that the best AURC is not always from the most sophisticated score: its own table shows raw LLM confidence with lower AURC (0.207) than the LLM-plus-combination arm (0.236) for one reader — [arXiv 2608.14617](https://arxiv.org/pdf/2608.14617). This is a useful warning that the combined score must be checked against raw confidence.

### Inferences
- The planner abstentions on stance questions are the AbstentionBench failure mode in miniature: evidence exists but is contested, and a reasoning or planning step tends to refuse. Separate "no evidence" abstention from "conflicting evidence" and answer the latter with a stance-attributed answer ("the record shows X and Y") rather than refusing.
- Test to reduce over-abstention without raising unsupported rate: fix the unsupported-claim budget (< 0.01) and sweep the abstention threshold along a risk-coverage curve. Report coverage at the threshold where selective risk <= 0.01, with a bootstrap interval. Posthumous's current gates (abstention >= 0.95 AND coverage >= 0.80) are a two-sided constraint that a single threshold may not meet; check whether they are jointly feasible on the current data before tuning.
- Compare three confidence signals on the same gold set: retrieval score margin, reranker score, and judge verdict. Pick the one with lowest AURC, and check it beats raw LLM confidence (per the 2608.14617 warning).
- Keep the abstention judge separate from the answer generator (AbstentionBench uses a separate judge model).

### Gaps
- No primary source found that reports how to reduce over-abstention without raising unsupported rate for grounded personal-history QA specifically. Most sources are general QA.
- Several headline results are preprints or listings; figures should be re-checked in full text before quotation.

---

## 3. Retrieval: hybrid search, multi-rewrite, contextual retrieval, late chunking, rerankers, HNSW

### Takeaway
Anthropic's contextual retrieval (2024) is the most cited evidence that prepending chunk context and adding BM25 plus reranking cuts retrieval failure substantially. Reciprocal rank fusion (RRF) with k around 60 is a robust default, but tuning k and candidate depth N on your own queries is worth a small amount of effort. HNSW ef_search is the main recall/latency knob, and published pgvector numbers are almost all vendor-run.

### Cited Findings
- Anthropic contextual retrieval (Sept 2024) reports top-20-chunk retrieval failure rate falling from 5.7% (baseline) to 3.7% with contextual embeddings, to 2.9% with contextual embeddings plus contextual BM25 (about 49% reduction); reranking adds further gains (average reduction of about 67% in the article's summary) — [Anthropic engineering](https://www.anthropic.com/engineering/contextual-retrieval); figures from search snippet, verify in the article. Caveat: the metric is whether the single golden chunk appears in top-k; it is narrow. A secondary source citing about 1.9% final failure was not confirmed in Anthropic's own text — unverified.
- Late chunking (Jina, arXiv 2409.04701) embeds the full document first and pools per chunk afterwards; needs no training and works with any long-context embedder — [arXiv](https://arxiv.org/abs/2409.04701).
- Merola and Singh (arXiv 2504.19754, April 2025) compare contextual retrieval and late chunking: contextual retrieval preserves semantic coherence better but costs more compute; late chunking is cheaper and tends to lose relevance and completeness — [arXiv](https://arxiv.org/abs/2504.19754).
- ColBERT (arXiv 2004.12832) is late-interaction multi-vector retrieval (per-token matching). It is a separate idea from late chunking despite the similar name — [arXiv](https://arxiv.org/pdf/2004.12832).
- RRF: the original paper's default is k=60. Elastic (vendor blog) reports a grid search where optimal k=20 and N=1000 for one bi-encoder on BEIR subsets, with only about 5% spread between best and worst combinations; RRF raised average NDCG@10 by 18% over BM25 alone and 1.4% over ELSER alone; a tuned linear combination can beat RRF but is less consistent and model-specific — [Elastic hybrid retrieval](https://www.elastic.co/blog/improving-information-retrieval-elastic-stack-hybrid). Vendor source; the original RRF paper was not checked directly.
- HNSW ef_search: pgvector default is 40 (Neon docs), settable per session with `SET hnsw.ef_search` — [Neon AI vector search optimization](https://neon.com/docs/ai/ai-vector-search-optimization.md). An ApsaraDB sample at m=16, ef_construction=100 reports recall about 0.63 at ef_search 10 (about 1,424 QPS) rising to about 0.87 at ef_search 80 (about 575 QPS) — [Alibaba Cloud pgvector HNSW test](https://www.alibabacloud.com/help/en/rds/apsaradb-rds-for-postgresql/pgvector-performance-test-based-on-hnsw-indexes). Single vendor, single machine, dataset not restated in the snippet.
- EnterpriseDB (2026, competitor comparison) reports VectorChord building an index at 1B vectors much faster than pgvector HNSW (1.2h vs 15.7h, vendor-run) — [EDB PDF](https://www.enterprisedb.com/sites/default/files/2026-06/pgvector_vs_VectorChord_benchmarks.pdf).

### Inferences
- Posthumous should measure recall@k against exact brute-force search on its own snapshots (e.g. 2k, 10k, 50k items). The published curves show the expected shape (ef_search up, recall up, QPS down) but not the shape for Posthumous's own embeddings and filters. Test: ef_search in {40, 80, 160, 320}; report recall@30 vs exact and p95 latency per tier; keep exact scan as the default below the size where HNSW recall drops under the target.
- Sweep RRF k in {10, 20, 40, 60} and per-retriever depth N in {50, 100, 500}; keep k=60 if the sweep is flat (the Elastic result suggests a small effect, so expect small gains).
- Contextual retrieval test: prepend a short per-chunk context (subject, date, speaker, source type) before embedding and BM25 indexing for autobiographical chunks; expected effect is fewer misses on claims that depend on date or entity context. Measure top-20 golden-chunk failure before and after. This is the cheapest candidate to try because it changes indexing only.
- A reranker over top-50 hybrid candidates is worth testing against the current pipeline with the same gold set; expected benefit concentrates on precision rather than recall, which matches the current citation-precision weak spot.
- Late chunking is unlikely to help with short autobiographical items; it is more relevant to long transcripts. Lower priority.

### Gaps
- No independent (non-vendor) 2025-2026 benchmark of pgvector ef_search versus latency at 10k-1M items was found. Treat all numbers above as indicative.
- Reranker-specific numbers (Cohere, bge-reranker, Jina) were not retrieved in this pass; the notes above do not quote them.
- Multi-rewrite / query decomposition gains were not sourced in this pass.
- pgvector iterative index scans for filtered queries: not searched; if Posthumous's filters reduce candidate sets, verify the current pgvector version's filtered-search behaviour in the official docs before relying on it.

---

## 4. Evaluation hygiene: judge bias, calibration, small-sample statistics

### Takeaway
LLM judges have systematic position bias that can be measured and reduced with balanced or swapped-order permutations. For small n (26-120), gate decisions should use intervals, not point estimates, and "zero failures in n" bounds are much wider than the gate values.

### Cited Findings
- Shi et al., "Judging the Judges" (arXiv 2406.07791): about 40 solution models, over 150,000 instances; position bias is systematic (not random), varies by judge and task, and depends on the quality gap between solutions; more than 80% consensus in about two-thirds of instances — [arXiv](https://arxiv.org/abs/2406.07791).
- Xu et al., "Am I More Pointwise or Pairwise?" (arXiv 2602.02219, listed as Findings of EMNLP 2026): rubric-based judging can show latent position bias; balanced-permutation aggregation improves judge-human correlation mainly for strongly biased models; a small number of random permutations is reported as sufficient — [arXiv](https://arxiv.org/html/2602.02219).
- The "over 80% agreement with humans" figure for strong judges is from MT-Bench (Zheng et al.) as summarised secondhand; original not checked — unverified here.
- Sample-size arithmetic (standard statistics, not from a source above): with zero observed failures in n trials, the 95% upper bound on the failure rate is about 3/n (rule of three). For the unsupported-claim gate (< 0.01) to be shown at 95% with zero failures, n must be roughly 300 or more claims, not 26-120 items.

### Inferences
- Gate on the lower confidence bound for pass metrics (coverage, recall, abstention) and on the upper bound for failure metrics (unsupported rate). Use bootstrap resampling by subject or by question (not by claim) to respect clustering; claims from the same question are correlated.
- Run every judge in both orders and report the disagreement rate as a judge-health metric. Use a judge family different from the generator where possible.
- Human audit cadence: a fixed stratified sample each release (e.g. all judge-disagreement cases plus a random slice of agreements), and report judge-human agreement with a chance-corrected statistic (Cohen's kappa) on that sample.
- Gold-set contamination: keep a held-out gold partition not used for prompt or threshold tuning; log the tuning history.

### Gaps
- No source was retrieved on bootstrap or significance tests for small-n RAG gates specifically; the rule-of-three and resampling advice are standard statistics, not sourced here.
- No source on gold-set contamination in RAG evaluation was retrieved.

---

## 5. Multilingual (English and Vietnamese) retrieval and FTS

### Takeaway
Public Vietnamese retrieval benchmarks are thin: MMTEB has only 18 Vietnamese datasets versus more than 300 English. BGE-M3 is a credible multilingual baseline, and several Vietnamese fine-tunes exist, but their scores are self-reported. PostgreSQL has no official Vietnamese text-search dictionary; syllable-level tokenisation is the known gap.

### Cited Findings
- VN-MTEB (arXiv 2507.21500, EACL 2026 Findings) notes MMTEB includes only 18 Vietnamese datasets versus more than 300 for English, and extends the benchmark with Vietnamese tasks — [arXiv](https://arxiv.org/html/2507.21500v1); MMTEB paper [arXiv 2502.13595](https://arxiv.org/pdf/2502.13595).
- BGE-M3 (arXiv 2402.03216) supports up to 8,192 input tokens and multilingual and cross-lingual retrieval — [arXiv](https://arxiv.org/pdf/2402.03216).
- Vietnamese fine-tunes built on BGE-M3 include nrl-ai/vietnamese-embedding-bge-m3 (Apache 2.0, reportedly about 300,000 training triplets) and AITeamVN/Vietnamese_Embedding (Apache 2.0). Their model cards show BGE-M3 scoring lower than the fine-tunes on retrieval metrics; these are developer self-reports, not MMTEB — [nrl-ai](https://huggingface.co/nrl-ai/vietnamese-embedding-bge-m3); [AITeamVN](https://huggingface.co/AITeamVN/Vietnamese_Embedding). No direct MMTEB or VN-MTEB score for BGE-M3 on Vietnamese retrieval was retrieved — unverified.
- PostgreSQL: no official Vietnamese dictionary found in the docs consulted. Community approaches use the `simple` template with a Vietnamese stopword list and the `unaccent` extension for diacritic-insensitive matching — [PostgreSQL text search dictionaries](https://www.postgresql.org/docs/19/textsearch-dictionaries.html); [community gist](https://gist.github.com/anhtran/de0691f848e115d841822baa6ee9f693); [Hashnode guide](https://hashnode-hub.vercel.app/posts/673ff1a9402eafe56a53f2bb).
- Vietnamese is space-delimited per syllable, so the default parser treats syllables as tokens, which hurts compound-word precision (reasoning from the sources above; no benchmark found). Application-layer segmentation via Vi-Tokenizer (JavaScript) is one option — [GitHub](https://github.com/nova3h/vitokenizer).

### Inferences
- Build a bilingual gold subset (English and Vietnamese queries over the same consented evidence) and compare BGE-M3, a Vietnamese fine-tune, and a Gemini or multilingual-e5 embedder on recall@30. Only adopt a model that wins on Posthumous's own VI subset, since public scores do not transfer.
- For FTS, test three configs on the VI subset: `simple` with stopwords; `simple` with `unaccent`; and application-side pre-segmented tokens stored in a parallel tsvector. Measure BM25/FTS recall contribution to RRF, not FTS alone.
- Cross-lingual check: a VI query against EN evidence (and reverse) is a specific test that is cheap to add.

### Gaps
- No Vietnamese-specific FTS segmentation benchmark found.
- Gemini embedding and multilingual-e5 Vietnamese numbers were not retrieved in this pass.
- Reliability of the community Vietnamese FTS configs was not checked against the PostgreSQL version Posthumous uses.

---

## Prioritised candidate experiments for Posthumous (ranked by cost and expected effect)

1. Citation labels: change gold to acceptable-evidence sets and add a three-level AIS label. Double-annotate the "valid but not gold" cases. Expected effect: fewer false precision failures; a more honest precision number. Cost: low to medium.
2. Judge permutation test: run the citation and abstention judges in both orders; report disagreement rate; add a human kappa check. Expected effect: measurable judge bias and a known error bar for the 0.98 precision gate. Cost: low.
3. Abstention split: separate "no evidence" from "conflicting or stance" cases and answer the latter with attribution. Expected effect: higher coverage on stance questions with no change to the unsupported-rate budget if the judge gate holds. Cost: low to medium. Verify on held-out stance items.
4. Risk-coverage sweep: plot selective risk versus coverage for retrieval margin, reranker score and judge verdict; choose the operating point where risk <= 0.01 with maximum coverage. Expected effect: determines whether abstention >= 0.95 and coverage >= 0.80 are jointly feasible. Cost: low.
5. Contextual chunk headers for autobiographical chunks (subject, date, speaker, source). Expected effect per Anthropic: fewer top-k misses; measure top-20 golden-chunk failure before and after. Cost: medium (re-index).
6. RRF k and N sweep ({10, 20, 40, 60} x {50, 100, 500}). Expected effect: small; keep 60 unless the sweep shows a clear gain. Cost: low.
7. HNSW ef_search sweep against exact search on Posthumous's own data at 2k, 10k, 50k items. Expected effect: identifies the lowest ef_search that holds recall@30 at the target. Cost: low.
8. Reranker over top-50 hybrid candidates. Expected effect: mainly precision. Cost: medium (latency and cost; check the free-tier budget first per Posthumous's memory notes).
9. Bilingual gold subset and embedder bake-off (BGE-M3 vs a VI fine-tune vs multilingual-e5). Expected effect: a model choice grounded in Posthumous's own VI data. Cost: medium.
10. Statistics: bootstrap intervals by question or subject; gate on bounds. For the unsupported-claim gate, count the claims needed for a meaningful zero-failure bound (about 300 or more). Expected effect: prevents passing or failing on noise at n=26-120. Cost: low.

## Source-quality notes
- Preprints and listings (2026 arXiv, NeurIPS 2026 listing) are flagged above and should be re-checked before citing.
- Vendor sources (Elastic, Alibaba Cloud, EDB, Neon, Anthropic) are primary for their own products or claims, but benchmark numbers are single-run; use as priors, not targets.
- Search returned abstracts and excerpts for most items; full-text verification of figures is recommended before quoting externally.
