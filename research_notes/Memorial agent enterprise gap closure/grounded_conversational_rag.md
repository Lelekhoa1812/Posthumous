# Grounded Conversational RAG with Strict Citation: Techniques and Measured Results (2024-2026)

## Query rewriting and decontextualisation for anaphoric and elliptical questions

### Takeaway
Conversational query rewriting has measured recall gains on QReCC and TopiOCQA, but the gains are dataset-dependent and in some papers rewriting hurts. Multi-rewrite fusion and retriever-guided rewriter training are the best-supported directions. I did not find measured numbers for HyDE or decontextualisation on anaphoric questions like "those years" or "then", so the fix for those is unverified.

### Cited Findings
- IterCQR (retriever-guided rewriter training, no human rewrites) reports state-of-the-art on QReCC and TopiOCQA; on TopiOCQA, adding expansion lifts recall@10 to 44.6 from 42.6 — [arXiv 2311.09820](https://arxiv.org/html/2311.09820v2) (figures taken from search-result snippets; full paper not opened)
- RETPO aligns a 7B open-source rewriter and reports recall@10 gains of 19.0 over the previous best BM25 baseline on QReCC — [arXiv 2402.11827](https://arxiv.org/pdf/2402.11827v2) (search snippet only; baseline definition not verified)
- AdaQR tunes a rewriter with DPO using retriever-independent answer-probability reward, trained from about 10% of rewrite annotations, evaluated on four open-domain CQA datasets — [arXiv 2406.10991](https://arxiv.org/abs/2406.10991). Abstract gives no recall numbers; I could not retrieve its tables.
- CMQR (SIGIR 2024) generates multiple rewrites per query and fuses ranked lists from the separate queries; the authors report this increases recall — [arXiv 2406.18960](https://arxiv.org/html/2406.18960v1) (no numeric values retrieved)
- Rewriting can degrade retrieval on QReCC, often through oversummarisation or loss of critical terms; a rewrite-free contextual retriever is proposed as the alternative — [arXiv 2509.19700](https://arxiv.org/pdf/2509.19700) (search snippet; numbers not retrieved)
- Anthropic's contextual retrieval adds document-level context to each chunk before embedding and BM25 indexing. On their internal evaluation (codebases, fiction, arXiv and science papers) top-20 retrieval failure falls from 5.7% to 3.7% with contextual embeddings (-35%), and to 2.9% with contextual embeddings plus contextual BM25 (-49%) — [Anthropic, Sept 2024](https://www.anthropic.com/engineering/contextual-retrieval). Note this is chunk-side contextualisation, not query-side.
- The same Anthropic evaluation reports 1.9% failure after adding a Cohere reranker over the top 150 chunks (-67%). The post states reranking adds "a small amount of latency"; the one-time indexing cost is $1.02 per million document tokens, and prompt caching is described as cutting latency by more than 2x and cost by up to 90% — [Anthropic](https://www.anthropic.com/engineering/contextual-retrieval). The metric is retrieval recall@20 only, not end-to-end answer quality (critique noted in search coverage; not independently verified).

### Inferences
- The strongest evidence-backed fix for elliptical questions is a history-conditioned rewrite that is also retrieval-aware: generate several rewrites, fuse their ranked lists, and keep the original turn as one branch so that rewriting cannot strictly lose recall. This follows from CMQR and ContextualRetriever together, but no paper tests it on a memorial-style corpus.
- Chunk-side contextualisation (Anthropic) is orthogonal to query rewriting and is likely to help when the record itself does not name the referent (for example, a letter about "the flights" with no year). Its cost is a one-time LLM pass per chunk, which the team can afford under the free-tier constraint only with prompt caching or batching.
- Expect rewriting to help topic-shift conversations (TopiOCQA-like) more than same-topic follow-ups, based on the QReCC versus TopiOCQA contrast across the sources. This is an inference, not a measured result for our data.

### Gaps
- No measured numbers found for HyDE on conversational retrieval. Not searched in depth within the budget.
- No measured latency figures for LLM-based rewriting per turn. The one-call overhead should be measured on our own stack.
- No study found that directly tests decontextualisation on deictic time expressions ("then", "those years").
- AdaQR and RETPO tables were not retrieved; their numbers above are snippet-level.

---

## Paraphrase questions and answer planning

### Takeaway
I found no published result that directly addresses a planner abstaining on paraphrase questions ("what question stayed with you?" against "When are we going to catch up?"). The closest supported approach is to separate relevance judgement from answer generation, judge passages on whether they answer the question in any wording, and measure that judge on paraphrase pairs. The sources on answer-or-abstain support this split, but none reports paraphrase-specific numbers.

### Cited Findings
- A sufficiency autorater (judging whether retrieved context is sufficient for the question), combined with model self-rated confidence, gave a better accuracy-coverage trade-off than confidence alone, though the reported gain is described as inconsistent — [arXiv 2411.06037](https://arxiv.org/pdf/2411.06037) (search snippet)
- Prompt-based abstention is reliable when evidence is missing but weak when a misleading passage is present; a verifier recovers coverage but fails when parametric memory and a misleading passage agree on the same wrong answer — [GRAB-RAG, AACL 2026](https://aclanthology.org/2026.aacl-long.153.pdf) (search snippet)

### Inferences
- Paraphrase abstention is probably a relevance-judgement error, not a retrieval error: the right passage is often in the top-k but the planner judges it as not answering. Splitting into (a) "does this passage answer the question, in any wording" and (b) "is the answer span in the passage" should reduce false abstention. This is an inference, and it should be tested with a paraphrase slice in our eval.
- Sufficiency judgement (a) on a paraphrase slice is the variable to measure; the team's existing relevance-prompt work is in this direction.

### Gaps
- No paper found with paraphrase-specific measured abstention rates. This is a gap that must be closed with our own eval.

---

## Citation and attribution methods: measured precision and recall

### Takeaway
LongCite (fine-tuned sentence-level citation) reports citation F1 of 69.2 to 72.0 on LongBench-Cite, with citation precision of 78 to 80 on LongBench-Chat. No reviewed method reports citation precision near 0.98. The gap to our target is larger than the best published numbers, so the 0.98 target likely needs a mechanical verification layer (exact span match against source offsets) rather than a model-judged citation score alone.

### Cited Findings
- LongCite-8B and LongCite-9B are fine-tuned on LongCite-45k (about 44,600 long-context QA examples, contexts up to 128k tokens) to generate answer and sentence-level citations in one pass — [arXiv 2409.02897](https://arxiv.org/abs/2409.02897)
- On LongBench-Cite (LAC-S strategy, Table 2 of the v3 HTML), average citation F1: GPT-4o 65.6, Claude-3-sonnet 67.2, GLM-4 65.4, LongCite-8B 72.0, LongCite-9B 69.2 — [arXiv 2409.02897v3](https://arxiv.org/html/2409.02897v3) (numbers read via a summarising fetch of the HTML; verify against the table before citing)
- On LongBench-Chat in the same table, citation precision: GPT-4o 53.5, Claude-3-sonnet 67.8, GLM-4 53.9, LongCite-8B 79.7, LongCite-9B 78.1; recall 46.7 (GPT-4o), 62.0 (LongCite-8B) — [arXiv 2409.02897v3](https://arxiv.org/html/2409.02897v3)
- Citation recall and precision in LongCite are scored by GPT-4o, not humans; a human evaluation on 150 LongBench-Chat responses is reported in a separate table (Table 6), whose figures I did not retrieve — [arXiv 2409.02897v3](https://arxiv.org/html/2409.02897v3)
- Correctness trade-off: on vanilla long-context QA, GPT-4o scores 78.2 and LongCite-8B 67.6 (Table 3 of v3). LongCite scores higher on the citation-conditioned correctness measure (71.7 for LongCite-8B against 69.4 for GPT-4o) — [arXiv 2409.02897v3](https://arxiv.org/html/2409.02897v3)
- ALCE (Gao et al., 2023; older, flag): benchmark with ASQA, ELI5 and QAMPARI; citation recall and precision are judged by TRUE, a T5-11B NLI model; citation F1 is their harmonic mean — [arXiv 2305.14627](https://arxiv.org/pdf/2305.14627). A secondary source reports automatic metrics agreeing with humans at 85.1% for citation recall and 77.6% for citation precision (unverified; I did not confirm this in the ALCE paper itself) — [alphaXiv ALCE page](https://www.alphaxiv.org/benchmarks/princeton-university/alce)
- AttributionBench (Li et al., Findings of ACL 2024, [arXiv 2402.15089](https://arxiv.org/html/2402.15089v1)): fine-tuned FLAN-T5-11B reaches 78.5 macro-F1 on the in-distribution average, GPT-3.5 without CoT 77.7, zero-shot GPT-4 with CoT 73.3. Out-of-distribution, the best is zero-shot GPT-4 with CoT at 78.9; fine-tuned AttrScore-FLAN-T5-3B reaches 84.2. The authors attribute over 66% of GPT-3.5 errors to insensitivity to fine-grained information, and report that larger models did not significantly help
- Anthropic's contextual retrieval source (above) is not a citation-precision measurement and should not be compared with these numbers

### Inferences
- Model-judged attribution tops out near 78 to 85 macro-F1 on public benchmarks (AttributionBench, ALCE TRUE). A judge at that accuracy cannot certify unsupported propositions below 0.01, so the verifier cannot be the only control. Our pipeline should use mechanical checks wherever possible: each cited span must be an exact character-offset substring of the approved record, and each quoted sentence must match the record string. This is an inference from the measured judge accuracy; it is not a published result.
- Sentence-level citation, as in LongCite, matches the memorial use case of quoting the person's own sentences. Sentence segmentation for Vietnamese is a risk: LongCite uses NLTK sentence indexing, which is not Vietnamese-aware. This is an inference that must be checked on our data.
- Measurement caveat: LongCite's precision is judged by GPT-4o, so their 79.7 is not comparable to an exact-span metric. Our 0.98 target would be easier to reach on quote-first extraction because span matches are checkable mechanically.

### Gaps
- Not retrieved: constrained decoding to source spans (for example, pointer or span-index decoding), quote-first extraction results, and post-hoc attribution (for example, Learning Fine-Grained Grounded Citations, [arXiv 2408.04568](https://arxiv.org/pdf/2408.04568), and Learning to Plan and Generate Text with Citations, [arXiv 2404.03381](https://arxiv.org/pdf/2404.03381)). The PDF fetch for 2408.04568 failed, so its numbers are not reported here.
- Not retrieved: LongCite Table 6 (human evaluation) and LongBench-Cite baseline details beyond Table 2.
- Not retrieved: ALCE baseline results tables.

---

## Reducing LLM nondeterminism for extraction

### Takeaway
Temperature 0 does not guarantee identical outputs. Practitioner guidance and one recent paper recommend running several samples and accepting only answers with high agreement. I did not find a controlled measurement of self-consistency for extraction, so the accuracy gain and cost trade-off are unmeasured here.

### Cited Findings
- A practitioner course on LLM data extraction recommends running extraction several times and using an answer only when a high proportion of attempts agree — [UMD CMSC398Z week 5](https://www.cs.umd.edu/class/fall2025/cmsc398z/weeks/week05/correct-extraction.html). Practical guidance, not a study.
- Self-consistency (sampling several responses and taking the most frequent) increases the number of LLM calls and so cost and latency — [A Practical Guide for Evaluating LLMs and LLM-Reliant Systems](https://arxiv.org/pdf/2506.13023) (search snippet)
- A paper on document-inconsistency detection reports that extra randomness at higher temperature rarely helped, and suggests lower temperature combined with self-consistency may be more effective — [arXiv 2601.02627](https://arxiv.org/pdf/2601.02627) (search snippet; the study's task is not the same as ours)
- "The Good, The Bad, and The Greedy" argues that LLM evaluation should not ignore non-determinism — [arXiv 2407.10457](https://arxiv.org/pdf/2407.10457). I could not retrieve its numerical findings (PDF fetch returned no readable text).
- Snippet-level claim (source not confirmed): temperature 0 can still diverge for identical inputs because of batch-size variation, kernel non-invariance and floating-point non-associativity. I could not tie this to a specific paper within budget.

### Inferences
- For our planner, the nondeterminism that flips answers should be handled by sampling k answers and accepting only when the quoted span is identical across samples. A quote that appears in a majority of samples and matches the record is more reliable than a free-text answer that varies. This is a design inference, and the cost is k times the planner calls.
- Because the planner is a Gemini flash-lite class model, the cost of k=3 to 5 may be acceptable within the free-tier budget, but this must be checked against the quota before use.

### Gaps
- No measured accuracy or variance reduction from self-consistency on extraction tasks.
- Could not retrieve the quantitative results of the nondeterminism paper (2407.10457).
- No measurement of n-best quote selection or ensembling.

---

## Abstention calibration: answer versus abstain

### Takeaway
Abstention can be made more accurate with a verifier or sufficiency signal, and reported results use risk-coverage curves. The best reported figure in the search results is a lift from 52.6% to 62.0% accuracy when the lowest-confidence 20% of queries are abstained on (80% coverage), and 78.0% selective accuracy at 50% coverage. These come from different benchmarks, so they are not comparable to our targets.

### Cited Findings
- SURE-RAG scores each claim-passage pair as support, refute or neutral and aggregates the scores into a calibrated answer-or-abstain decision; it reports better low-coverage selective-answering risk than pooling baselines — [alphaXiv 2605.03534](https://www.alphaxiv.org/abs/2605.03534.md) (search snippet; figures not retrieved)
- A RAG paper reports that abstaining on the lowest-confidence 20% of queries lifts accuracy from 52.6% to 62.0%, and that 50% coverage reaches 78.0% selective accuracy — [arXiv 2605.01302](https://arxiv.org/pdf/2605.01302) (search snippet; benchmark not verified)
- Several papers argue accuracy alone is insufficient and recommend reporting coverage together with selective risk — [arXiv 2609.17516](https://arxiv.org/pdf/2609.17516) (search snippet)
- "Trust or Abstain? A Self-Aware RAG Approach" proposes self-aware abstention — [arXiv 2605.18792](https://arxiv.org/pdf/2605.18792). Numbers not retrieved.

### Inferences
- Our target of supported-answer coverage at 0.80 with unsupported propositions below 0.01 is a selective-risk target. The right measure is risk at fixed coverage, reported as a curve, and the gate should be a verifier on claim-passage support (SURE-RAG style) rather than planner confidence (GRAB-RAG shows confidence alone fails when misleading evidence is present).
- Coverage at 0.80 and risk below 0.01 together are unlikely to be met by a single threshold. A two-stage gate is more plausible: mechanical span checks first, then claim-level verification, abstaining on whatever fails.

### Gaps
- No paper found with a measured selective risk at 80% coverage on a citation-grounded personal-record setting.
- SURE-RAG, Trust-or-Abstain and 2609.17516 figures not retrieved.

---

## Evaluation of citation quality: metrics and judge reliability

### Takeaway
Standard practice is citation precision (each citation supports its statement) and citation recall (each statement is fully supported by its citations), often combined into F1, with NLI-based or LLM judges. Judge reliability against humans is around 78 to 85% in the one reported figure, which is not enough to certify a 0.01 error rate without a human-audited sample.

### Cited Findings
- ALCE defines citation recall and precision and uses the TRUE NLI model for entailment; citation F1 is their harmonic mean — [arXiv 2305.14627](https://arxiv.org/pdf/2305.14627)
- ALCE automatic metrics: 85.1% accuracy for recall and 77.6% for precision against human labels (secondary source; unverified) — [alphaXiv ALCE page](https://www.alphaxiv.org/benchmarks/princeton-university/alce)
- AttributionBench: judges reach about 78 macro-F1 with fine-tuning and 73 zero-shot GPT-4 with CoT in-distribution — [arXiv 2402.15089](https://arxiv.org/html/2402.15089v1)
- LongCite uses GPT-4o as the judge for citation precision and recall, with a separate human evaluation (Table 6) — [arXiv 2409.02897v3](https://arxiv.org/html/2409.02897v3)

### Inferences
- A judge at roughly 78 to 85% agreement with humans cannot support a claim that unsupported propositions are below 1%. Certification needs a human-audited random sample with a confidence bound, plus mechanical span checks that need no judge.
- LongCite's GPT-4o-judged precision is not comparable to our span-level precision. Our evaluation should report both an exact-span precision and a judge-based support rate, and keep the two separate.

### Gaps
- No reliability figure for LLM judges on personal or autobiographical text.
- LongCite Table 6 human agreement numbers not retrieved.
- RAGAS and ARES were not searched within budget.

---

## Vietnamese-specific retrieval issues

### Takeaway
Vietnamese retrieval benchmarks exist (VCS, VN-MTEB, a 2026 EACL Findings benchmark). These sources note noisy corpora with missing diacritics and flexible word order. I found no benchmark that isolates tone, diacritic or word-segmentation effects as controlled variables.

### Cited Findings
- A 2026 EACL Findings paper presents a comprehensive benchmark of lexical, dense and hybrid retrieval for Vietnamese across several domains, introduces two datasets from counselling and customer-service interactions, and notes that its corpora are noisy and include missing diacritics — [ACL Anthology 2026.findings-eacl.110](https://aclanthology.org/2026.findings-eacl.110v2.pdf) (search snippet)
- Vietnamese Context Search (VCS) benchmark evaluates embedding models on retrieval and reranking, built from existing Vietnamese datasets — [arXiv 2503.07470](https://arxiv.org/abs/2503.07470v1)
- VN-MTEB: 41 datasets across six tasks, created by translating English MTEB data with an automated framework — [arXiv 2507.21500](https://arxiv.org/html/2507.21500v1)
- ViRanker reranker paper cites flexible word order, rich diacritics and syntactic ambiguity as obstacles for models — [arXiv 2509.09131](https://web3.arxiv.org/pdf/2509.09131)
- Vietnamese RAG and LLM work with a comprehensive evaluation is referenced in [arXiv 2403.01616](https://ar5iv.labs.arxiv.org/html/2403.01616); not opened.

### Inferences
- Machine-translated benchmarks (VN-MTEB) may not reflect the informal, diacritic-light register of personal letters and chats. A small in-domain Vietnamese relevance set from the record corpus is needed before choosing an embedding model.
- Diacritic normalisation (applying the same accent-stripping to query and corpus, or indexing both) is a plausible low-cost fix for missing-diacritic records. This is an inference; no measured gain was found.
- Sentence segmentation for citation spans must be Vietnamese-aware, since the sentence-level citation approach depends on it (see Citation section).

### Gaps
- No measured results on tone or diacritic sensitivity of embedding models.
- No measured results on Vietnamese word segmentation (for example, a tokenizer such as underthesea or VnCoreNLP) in retrieval.
- Specific embedding model scores on VCS or VN-MTEB not retrieved.

---

## Overall gaps and priorities for the team

- The strongest measured results are: Anthropic contextual retrieval (retrieval recall only), LongCite citation F1 (judge-based), AttributionBench (judge accuracy ceiling around 78 to 85%). None reports a citation precision near 0.98 or an unsupported-proposition rate below 0.01 for a judge-based system.
- Priority experiments suggested by the evidence (inference): (1) exact-span mechanical checks on every citation; (2) claim-level support verifier with a risk-coverage curve; (3) multi-rewrite fusion including the raw turn for retrieval; (4) k-sample consensus on quote spans; (5) a paraphrase slice in the eval set, plus a Vietnamese-specific retrieval slice.
- Budget note: this research used about 16 tool calls. Several planned fetches (ALCE tables, AdaQR tables, HyDE, constrained decoding, quote-first extraction, LongCite Table 6, the nondeterminism paper) failed or were not reached. Those are listed as gaps rather than filled from memory.
- Verification note: LongCite Table 2 and Table 3 numbers were read through a summarising fetch of the arXiv HTML and should be checked against the paper before being quoted externally. Snippet-level figures are marked as such.
