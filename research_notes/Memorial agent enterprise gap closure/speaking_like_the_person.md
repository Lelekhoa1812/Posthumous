# Speaking Like the Person: Idiolect, Rhythm and Emotional Manner Without Invented Facts

Scope note: findings below come from search-result snippets and abstracts (about 18 searches, no full-page fetches). Figures are reported as the search results stated them and should be checked against the source papers before they are quoted in a report. Nothing here was verified against the project's own eval data.

## 1. Idiolect modelling and authorship style transfer

### Takeaway
Few-shot prompting with the person's own writing helps style fidelity, but it is genre-dependent and LLM output stays statistically distinguishable from human text. Authorship-verification models and style-embedding benchmarks give a measurable target for likeness, so the eval should be built on them rather than on impressions.

### Cited Findings
- Wang et al. (EMNLP 2025 Findings, "Catch Me If You Can? Not Yet") test whether LLMs imitate a person's implicit style from a few samples. They score outputs with authorship attribution, authorship verification, style metrics and AI detection, over 40,000 generations per model and 400+ real authors. LLMs approximate user style in structured genres (news, email) but struggle with informal blogs and forums. [Wang et al. 2025](https://arxiv.org/pdf/2509.14543)
- Jemama and Kumar (arXiv, Sep 2025, preprint) report that prompting strategy affects stylistic fidelity more than model size, and that few-shot prompting gives much higher style-matching accuracy than zero-shot. Their matched outputs were also statistically more regular than human text (lower perplexity), so fidelity and detectability are separate problems. [arXiv 2509.24930](https://arxiv.org/abs/2509.24930v1)
- PersonaBench (arXiv 2608.19746) gives a practical few-shot baseline (five randomly sampled posts plus a match-the-style instruction) and a two-stage method that builds a style profile from samples and generates from the profile without raw text. The title frames the problem as an "authorship gap" in LLM personalisation. [PersonaBench](https://arxiv.org/pdf/2608.19746)
- LUAR (Rivera-Soto et al., EMNLP 2021) is a universal authorship representation. It tests cross-domain transfer across Amazon reviews, fanfiction and Reddit, with transfer good for some domain pairs and poor for others. Checkpoints exist (LUAR-MUD, LUAR-CRUD). A 2023 follow-up (arXiv 2308.11490) asks whether LUAR embeddings capture style, using content-word masking. [LUAR, EMNLP 2021](https://aclanthology.org/2021.emnlp-main.70); [code and checkpoints](https://github.com/noa/uar); [2023 follow-up](https://ar5iv.labs.arxiv.org/html/2308.11490)
- LUAR training data caveat: the LLNL repository notes Reddit's API terms prohibit training on user data without the original poster's permission. Any reuse of Reddit-trained checkpoints needs that check. [LLNL LUAR repository](https://software.llnl.gov/news/2023/02/15/luar-new/)
- STEB (Style Text Embedding Benchmark, arXiv 2606.31741) covers 96 datasets in 7 languages (authorship verification, authorship retrieval, AI-text detection). Its authors report that semantic embeddings consistently underperform on style tasks and that no style embedding wins everywhere. The search showed a 2026 EMNLP version, which should be checked. [STEB](https://arxiv.org/pdf/2606.31741)
- Style embeddings used for measuring: STAR (arXiv 2310.11081) and mStyleDistance (arXiv 2502.15168). [STAR](https://ar5iv.labs.arxiv.org/html/2310.11081); [mStyleDistance](https://arxiv.org/abs/2502.15168v1)
- I could not confirm a definition or source for the acronym "STEL" as a style-embedding benchmark. The only match was a STEL accuracy task reported in an iBERT paper (arXiv 2510.09882), with an approximately 8-point gain over SBERT-style baselines. Do not cite "STEL" without checking the original.

### Inferences
- The project's repeated-phrase gate measures the same thing as the Wang et al. evaluation (lexical habit). Use authorship verification (for example LUAR or a retrained verifier) on held-out real messages versus generated messages as a second, independent check. Do not use the verifier as a generator-side reward.
- Few-shot exemplars should be drawn from the person's own records and selected for the register of the turn (informal versus formal, Vietnamese address pair), since the research says genre dominates fidelity.
- A two-stage design (derive a style profile from the records, then generate from the profile plus the grounded facts) fits the constraint that the style step should only shape framing. It also keeps the raw records out of the generator's free text.

### Gaps
- No reported human-likeness or authorship-verification number was found for a memorial or grief persona. The numbers above are for other genres and corpora.
- No Vietnamese-specific authorship or style-transfer result was found in this search.

## 2. Grounded persona chat: consistency, faithfulness, separating style from content

### Takeaway
Persona benchmarks measure consistency and role adherence, and they do not separate factual grounding from voice. The usable pattern is per-utterance checking with regeneration on drift, which maps onto the project's citation gate.

### Cited Findings
- RoleLLM (Wang et al., arXiv 2310.00746; Findings of ACL 2024) provides RoleBench with 168,093 samples over 100 roles. Evaluation uses Rouge-L (speaking-style imitation, answering accuracy, role knowledge), GPT-based scoring and human evaluation. The search snippets disagreed on the English/Chinese role split, so it should be checked. [RoleLLM](https://arxiv.org/abs/2310.00746); [ACL Anthology](https://aclanthology.org/2024.findings-acl.878)
- CharacterEval (Tu et al., ACL 2024) is a Chinese benchmark with 1,785 multi-turn dialogues (11,376 examples) and 77 characters from novels and scripts. It uses 13 metrics across conversational ability, character consistency, attractiveness and personality back-testing. It also releases CharacterRM, a reward model that the authors say correlates better with human judgement than GPT-4 does. [CharacterEval](https://aclanthology.org/2024.acl-long.638)
- The classic PersonaChat consistency metric is the C score (Madotto et al., 2019), an NLI-based judgement of consistency with persona sentences, reported to align with human consistency ratings. [PersonaChat successors search summary](https://arxiv.org/pdf/2603.02876)
- Eval4Sim (arXiv 2603.02876, 2026) scores persona simulations on adherence, consistency and naturalness against human PersonaChat dialogues. Its consistency measure uses authorship verification. All simulations drift toward higher entailment and lower neutrality than human dialogue. [Eval4Sim](https://arxiv.org/pdf/2603.02876)
- Long-dialogue persona fidelity (arXiv 2512.12775) reports persona alignment can fade over long conversations. [arXiv 2512.12775](https://www.arxiv.org/pdf/2512.12775)
- PACE (arXiv 2605.00227) runs a per-utterance consistency evaluator scoring 0 to 1 and triggers regeneration when an utterance drifts from the persona. [arXiv 2605.00227](https://arxiv.org/pdf/2605.00227)

### Inferences
- The strongest fit to the project is a per-utterance verifier that checks only the non-factual framing against the persona, with regeneration on failure, while cited quotes are passed through verbatim. This keeps the citation gate and the style gate separate.
- The research does not provide a standard way to separate style from content. The project's design (quoted or tightly paraphrased records for facts, style for framing only) is itself the separation mechanism, so it should be tested with a claim-level check (any factual token not present in a cited record fails).
- Persona benchmarks reward attractiveness and entailment with the persona, which may encourage more factual assertion. This is a reason to keep the fact channel closed.

### Gaps
- No study found that measures invented-fact rates under a style prompt in a grounded memorial setting. This is the project's central risk and needs its own eval.
- The "PersonaChat successor" question has no single agreed benchmark in these results.

## 3. Controlling repetition of signature phrases and spoken length

### Takeaway
Token-level repetition penalties are blunt and can hurt accuracy. For a count-based gate such as "no phrase above 2x the person's own rate", a post-generation check with targeted rewrite or regeneration is more controllable than decoding penalties.

### Cited Findings
- Repetition is self-reinforcing: once a phrase appears, the model can assign it more probability (Raschka FAQ). Token-level repetition penalties lower the probability of tokens already seen. Presence, frequency and no-repeat n-gram variants exist, and need conservative settings. [Raschka FAQ](https://sebastianraschka.com/faq/docs/repetition-loops-generation.html); [Foundations of LLMs, arXiv 2501.09223](https://arxiv.org/pdf/2501.09223)
- A study of reasoning models found that repetition penalties add randomness and often reduce correctness. [arXiv 2511.00536](https://arxiv.org/pdf/2511.00536)
- DRY (don't repeat yourself) sampling targets phrase-level repeats that token-level penalties miss. It is described in a practitioner post, so treat it as practical rather than evidence. [DEV Community](https://dev.to/superorange0707/stop-the-llm-from-rambling-using-penalties-to-control-repetition-5h8)
- The same practitioner sources suggest a prompt-level instruction to avoid specific stock wording, a low-risk option (blog-level evidence only). [DEV Community](https://dev.to/superorange0707/stop-the-llm-from-rambling-using-penalties-to-control-repetition-5h8)
- Arxiv 2512.04419 (production repetition study) and the Aspose repetition-penalty docs were also returned but not read. [arXiv 2512.04419](https://arxiv.org/abs/2512.04419v1)

### Inferences
- Because the gate is a rate against the person's own baseline, compute each candidate phrase's n-gram rate in the person's corpus first and ban only phrases above threshold, rather than applying a global penalty. This keeps natural phrases the person really used.
- Apply the check after generation: if a banned phrase appears, regenerate that sentence with the phrase listed as forbidden, then re-run the citation check. This avoids changing the decoder for every turn.
- Length: enforce a word budget in the generation schema, and split long framing sentences after generation. Quoted record text must not be split or altered, since it is the citation. Where a quote alone exceeds 35 words, the fix is a shorter quoted span, not a rewritten quote. The 7% over-35-word tail is probably concentrated in quotes; check this before changing the generator.

### Gaps
- No peer-reviewed comparison of DRY or n-gram bans against post-hoc regeneration for persona speech was found.
- No spoken-reply length study for TTS was found in this search.

## 4. Prosody, paralinguistics and disfluency in cloned TTS

### Takeaway
Emotion and tone tags in Fish Audio and ElevenLabs can make delivery more expressive, but the vendor syntax has changed and the Fish Audio S1 tag set is being retired. Disfluency evidence is mixed: it can raise perceived human-likeness, and it raises transparency and deception concerns.

### Cited Findings
- Fish Audio S2 uses square-bracket cues such as [happy] at the start of sentences. Tone markers (for example [soft tone], [emphasis]) and sound effects (laughing, sobbing) are available. The docs advise one primary emotion per sentence and about three tags per sentence at most. [Fish Audio emotions (developer guide)](https://docs.fish.audio/developer-guide/core-features/emotions); [best-practice page](https://docs.fish.audio/developer-guide/best-practices/emotion-control.md)
- Fish Audio S1 uses parenthesis tags with a fixed set. S1 is deprecated and will be retired on 31 December 2026. After that, s1 requests are served by s2.1-pro, and the API does not convert parenthesis tags to bracket cues, so tags must be rewritten. Today's date is 3 December 2026, so this is four weeks away. [Fish Audio emotion reference](https://docs.fish.audio/api-reference/emotion-reference)
- Fish Audio's pages disagree on the number of tags (one lists 64+, another 24 basic, 25 advanced, 5 tone markers and 10 or 11 audio effects). The developer guide is the most current reference, but the list must be verified against the live docs. [Fish Audio emotion reference](https://docs.fish.audio/resources/emotion-reference)
- ElevenLabs states that the same audio tags work on Eleven v3 and v4, that v4 is recommended, and that v3 and v4 do not support SSML. Tags are bracketed and placed where the delivery should change. [ElevenLabs audio tags help page](https://elevenlabs.io/docs/help-center/product/core-capabilities/text-to-speech/how-do-audio-tags-work-with-eleven-v3-and-v4); [ElevenLabs v3 audio tags blog](https://elevenlabs.io/blog/v3-audiotags)
- Runware's third-party guide notes that punctuation (ellipses, periods) often shapes delivery before a tag is needed. [Runware guide](https://runware.ai/docs/models/elevenlabs-v3/guides/directing-with-audio-tags.md)
- Hassan, Lison and Halvorsen (arXiv 2412.12710) use a LoRA-tuned Llama-2-7b on Switchboard to insert disfluencies before TTS. Token-level evaluation shows the placement was learned, with a tendency to over-generate. A human study measured naturalness and intelligibility. [arXiv 2412.12710](https://arxiv.org/html/2412.12710v1)
- In the same line of work, Bark did best overall among Bark, Tortoise and OpenAI TTS for disfluent speech in a pilot, though all produced buzzing and long pauses. [arXiv 2412.12710](https://arxiv.org/pdf/2412.12710)
- A Japanese study (Mokhtari et al., JNLP) found a significantly higher share of respondents rated disfluent synthetic speech as more human-like. [JNLP](https://www.jstage.jst.go.jp/article/jnlp/33/1/33_186/_article)
- Fillers in spoken language understanding: listeners were split. Some felt fillers improved naturalness, others expected fluent agents. Disfluent responses led some callers to believe they were speaking to a human, a naturalness-safety trade-off. [Fillers in SLU, arXiv 2301.10761](https://arxiv.org/pdf/2301.10761)
- KTH (Székely et al., 2019) found participants divided on whether a robot should sound hesitant, with objections that it blurs the human-machine line. [KTH 2019](https://people.kth.se/%7Eghe/pubs/pdf/szekely2019how.pdf)

### Inferences
- Migrate tags to S2 bracket syntax now, and test on the S2 model rather than waiting for the forced cutover.
- Use tone markers and punctuation before emotion tags. Limit to one emotion tag per sentence.
- Disfluency insertion is the riskiest prosody lever for a memorial agent. It can make a synthetic voice read as a real person, which conflicts with the mandatory AI label per ADR 0007. If it is used at all, keep it to light, deterministic filler (for example a single "um" at a clause start) and never insert it into cited quotes, so the recording's text still matches the record.
- Note also that a cloned voice reading a quote in a different emotional register from the record can misrepresent the person. Emotion tags should therefore be set from the record's own evidence (for example, a transcription's stated tone) rather than inferred from the text.

### Gaps
- No study was found that compares tagged versus untagged cloned-voice naturalness for a specific vendor's current model.
- No study was found that measures trust impact of disfluency in a grief or memorial setting.

## 5. Emotional mirroring, empathy and harm in grief contexts

### Takeaway
Empirical grief-bot research is mostly small, qualitative and recent (2023 to 2026). Users report comfort, but ethics papers and interview studies flag dependence, unwanted hauntings and consent. Emotional mirroring should be low intensity and should not simulate the deceased's emotional state as fact.

### Cited Findings
- CHI 2023 (Xygkou et al.): interviews with 10 mourners who used chatbots. The authors identify seven roles the bots played, including listener, simulated deceased person, romantic partner, friend and emotion coach. [CHI 2023 summary via Kent repository](https://kar.kent.ac.uk/id/document/3412248)
- CHI EA 2026 (Li and Lan, arXiv 2603.01017): interviews with 26 users. Users actively shape the deceased's digital representation rather than receiving it passively. [arXiv 2603.01017](https://arxiv.org/html/2603.01017v1)
- arXiv 2605.21390 (2026): 16 participants compared a "reincarnation" framing with a "representation" framing. Participants preferred reincarnation for its immediacy and shared fears of over-reliance. [arXiv 2605.21390](https://arxiv.org/html/2605.21390)
- A Frontiers in Digital Health study (2026) interviewed 25 people in Guangdong, China, on public perceptions. [Frontiers](https://www.frontiersin.org/journals/digital-health/articles/10.3389/fdgth.2026.1852514/full)
- Science News reports a study in which the bot drew on a brief survey about the deceased and a human researcher reviewed replies before they reached participants. I could not confirm the venue. [Science News](https://www.sciencenews.org/article/ai-ghosts-grief-facts-wrong-chatbot)
- Cambridge-linked work argues that the digital afterlife industry could cause long-term psychological harm, including a deadbot becoming a draining daily presence and a user being unable to suspend a simulation tied to a service contract. It recommends opt-out mechanisms and bans on advertising. [CORDIS](https://cordis.europa.eu/article/id/451347-move-over-chatbot-here-comes-the-deadbot); [Cambridge](https://www.cam.ac.uk/research/news/call-for-safeguards-to-prevent-unwanted-hauntings-by-ai-chatbots-of-dead-loved-ones)
- A philosophy paper argues deathbots could hinder grief processing and that users may come to feel they need the bot. [PMC9684218](https://pmc.ncbi.nlm.nih.gov/articles/PMC9684218/)
- A University of Virginia release flags engagement-driven design as a dependency risk. [EurekAlert](https://www.eurekalert.org/news-releases/1126077)
- A JMIR-reported 2023 study found most of 10 mourners rated chatbots very helpful. A separate study of 53 therapists and grievers strongly rejected griefbots. Both are reported second-hand here. [JMIR](https://www.jmir.org/2026/1/e111086)

### Inferences
- Evidence of benefit is qualitative and small. Evidence of harm is mainly ethics argument. Neither supports a claim of clinical benefit, and the report should say so.
- For the agent's emotional manner: keep warmth but avoid mirroring intensity (for example, do not escalate grief in the bot's own voice), avoid first-person statements of feeling the deceased never recorded, and include a clear user exit.
- The "simulated deceased person" role identified by CHI 2023 is the one most at odds with the evidence rule. Framing as a representation built from records (as in the 2026 reincarnation-versus-representation study) is the more defensible option.

### Gaps
- No CSCW paper was found in these searches, despite the brief naming CSCW.
- No longitudinal study of harm in memorial or griefbot use was found.

## 6. Vietnamese kinship address, register and code-switching

### Takeaway
Vietnamese address pronouns are relational pairs that encode kinship, age, status and affect, and their meaning depends on context. The search found linguistics sources but no computational work on generating or selecting address terms for a deceased person's voice.

### Cited Findings
- Vietnamese pronouns usually connote a degree of kinship. Kinship terms can be used with anyone, and one term often covers relatives by blood or marriage up to three generations. Regional variants exist (for example "o" for "cô" in Central Vietnam). [Wikipedia, Vietnamese pronouns](https://en.wikipedia.org/wiki/Vietnamese_pronouns)
- A University of New England thesis (Ton and Ndhlovu) argues most Vietnamese address terms have affective meanings that are not innate and can be read only with the other terms and the situational context. [UNE thesis](https://rune.une.edu.au/web/bitstream/1959.11/22577/5/open/SOURCE03.pdf)
- Each pronoun pair is relational: choosing the term for "you" fixes the term for "I". Tôi is used in formal contexts and mình in intimate ones such as between spouses. [VJOL article](https://vjol.info.vn/index.php/tnu/article/download/103257/87061/)
- A 2024 Vietnamese journal article examines how address terms shift with life changes such as becoming a parent or grandparent. [Vietnamese journal, 2024 (via search)](https://so03.tci-thaijo.org/index.php/jla_ubu/article/download/242702/164561)
- A community generator (Hung Nguyen, GitHub) maps age gaps to pronoun pairs. It is not an authoritative source and should not be used as a rule set. [Address and honorifics reference](https://hungnguyen18.github.io/vietnamese-name-generator/api/address.html)

### Inferences
- The pronoun pair must come from the records (what the person called the viewer, and what they called others), not from a generic age-gap table. If the records do not show the pair for this relationship, the agent should ask the user or use a neutral form and mark it as unknown.
- Address pairs are part of the factual channel for Vietnamese: a wrong kinship term misstates the relationship. Treat them under the same citation rule.
- Code-switching (English and Vietnamese in one reply) should follow the records' pattern for that person, not a default.

### Gaps
- No NLP or dialogue-system paper on Vietnamese address-term generation was found. Follow-up searches should try "Vietnamese pronoun resolution", "Vietnamese address term prediction" and "Vietnamese dialogue kinship".
- No study measured whether Vietnamese speakers judge a generated kinship term as correct or as a likeness failure.

## Cross-cutting recommendations for the project (inferences only)

1. Build the eval on authorship verification and style-embedding measures (LUAR, STEB-style tasks) on held-out records, separate from the repetition gate. Report both.
2. Keep the style step non-factual: pass the person's own sentences as few-shot exemplars, derive a style profile, and check framing against the persona with per-utterance regeneration (PACE-like). Run a claim-level check that every factual token traces to a cited record.
3. Replace any global repetition penalty with a per-phrase cap derived from the person's own n-gram rates, applied post-generation with targeted regeneration.
4. Fix length in the generation schema. Do not alter quoted text to meet the 35-word limit; shorten the quoted span or split framing around it.
5. Migrate Fish Audio tags to S2 bracket syntax before 31 December 2026. Keep to one emotion tag per sentence and prefer punctuation and tone markers.
6. Do not add disfluency to cited quotes. Treat any filler insertion as a transparency decision given ADR 0007's AI-label rule.
7. For Vietnamese, take address pairs from the records and mark them unknown when absent.

## Source quality notes
- Peer-reviewed: Wang et al. (EMNLP 2025 Findings), RoleLLM (Findings ACL 2024), CharacterEval (ACL 2024), LUAR (EMNLP 2021), CHI 2023 (Xygkou et al.).
- Preprints (2025 to 2026, not peer-reviewed as far as checked): Jemama and Kumar, PersonaBench, STEB, Eval4Sim, PACE, arXiv 2603.01017, arXiv 2605.21390, arXiv 2412.12710 (check venue).
- Vendor docs: Fish Audio (S1 retirement date is stated on the docs page and should be re-checked), ElevenLabs.
- Third-party blog or news: DEV Community, Runware, Science News, EurekAlert, CORDIS, JMIR News summary.
- Vendor tag counts disagree across pages. Do not quote a count without checking the live docs.
