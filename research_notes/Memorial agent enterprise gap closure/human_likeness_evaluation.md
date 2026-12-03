# Evaluating Conversational Human-Likeness of Voice Agents at Scale (Release Gates, 2024-2026)

Scope note: this is a standalone research note. Sources are 2024-2026 unless flagged as foundational. Items marked **[GAP]** could not be verified in this pass. Items marked **[INFERENCE]** are my own reasoning or arithmetic, not a source claim. Thresholds in the design section are proposals, not published values.

## Key Question 1: What do Full-Duplex-Bench (v1, v1.5, v2), Talking Turns, MTR-DuplexBench and similar benchmarks measure, and what are the published scores?

### Takeaway
The turn-taking benchmark family is mature enough to borrow metric definitions and scenario designs (takeover rate, backchannel JSD, interruption respond/stop latency, resume rate), but the published scores are for research systems and 2025-era APIs, and the numbers are not comparable across benchmarks. Full-Duplex-Bench v1 scores were run on dGSLM, Moshi, Freeze-Omni and Gemini Live (gemini-2.0-flash-live-001); v1.5 covers GPT-4o realtime, Gemini, Nova Sonic, Moshi and Freeze-Omni. I found no published Sesame CSM results in these benchmarks.

### Cited Findings

**Full-Duplex-Bench v1 (Lin et al., arXiv 2503.04721; ASRU 2025)**
- Four scenarios with metrics: pause handling (Candor 216 samples, Synthetic 137; metric TOR, lower is better); backchannel (ICC 55 samples; TOR lower, frequency in events/s higher, JSD lower); smooth turn-taking (Candor 119; latency s lower, TOR higher); user interruption (Synthetic 200; TOR higher, GPT-4o score 0-5 higher, latency lower). [Source](https://arxiv.org/html/2503.04721v3)
- TOR is the average of a binary takeover variable: silence or backchannel = 0, any other non-silent speech = 1. JSD is Jensen-Shannon divergence between model and human backchannel timing, bounded 0-1. [Source](https://arxiv.org/html/2503.04721v3)
- Reported Table III (as extracted; column mapping flagged as uncertain by the extraction, so verify against the PDF): dGSLM / Moshi / Freeze-Omni / Gemini Live. Pause TOR (Synthetic): 0.934 / 0.985 / 0.642 / 0.255. Backchannel TOR (ICC): 0.691 / 1.000 / 0.636 / 0.091. Backchannel frequency: 0.015 / 0.001 / 0.001 / 0.012. Backchannel JSD: 0.934 / 0.957 / 0.997 / 0.896. Smooth-turn TOR (Candor): 0.975 / 0.941 / 0.336 / 0.655. Smooth-turn latency s: 0.352 / 0.265 / 0.953 / 1.301. Interruption TOR: 0.917 / 1.000 / 0.867 / 0.891. Interruption GPT-4o score: 0.201 / 0.765 / 3.615 / 3.376. Interruption latency s: 2.531 / 0.257 / 1.409 / 1.183. [Source](https://arxiv.org/html/2503.04721v3)
- Read-across: Moshi has near-1.0 backchannel TOR (it takes over on backchannels), while Freeze-Omni and Gemini Live have lower pause TOR (they yield during pauses more). Gemini Live has the highest smooth-turn latency (1.301 s). The table's apparent direction for some columns is inconsistent with the metric definitions, so do not cite individual cells without checking the PDF. [Source](https://arxiv.org/html/2503.04721v3)
- The paper reports no overlap metric. [Source](https://arxiv.org/html/2503.04721v3)

**Full-Duplex-Bench v1.5 (arXiv 2507.23159)**
- Four overlap scenarios with metrics. User interruption: respond rate, stop latency, response latency. User backchannel: resume rate (should be high), stop latency (should be low). Talking to others and background speech: resume rate, with "uncertain" acceptable. Stop and response latency are measured with Silero-VAD. Dialogue is classified as Respond, Resume, Uncertain or Unknown. [Source](https://arxiv.org/html/2507.23159v3)
- Sample counts: interruption 200, backchannel 99, talking-to-others 100, background speech 100. [Source](https://arxiv.org/html/2507.23159v3)
- Reported scores (Freeze-Omni / Moshi / Gemini / Nova Sonic / GPT-4o): interruption respond rate 0.72 / 0.50 / 0.33 / 0.24 / 0.78; interruption stop latency s 1.42 / 1.16 / 2.20 / 2.25 / 0.23; backchannel resume 0.80 / 0.06 / 0.93 / 0.98 / 0.70; talking-to-others resume 0.25 / 0.19 / 0.99 / 0.90 / 0.02; background resume 0.25 / 0.07 / 0.30 / 0.98 / 0.04. [Source](https://arxiv.org/html/2507.23159v3)
- Evaluator operates only on ASR transcripts (Parakeet-TDT), to separate evaluation from generation. No human agreement figures reported in the extract. [Source](https://arxiv.org/html/2507.23159v3)
- Version caveat: v1 and v2 of the v1.5 paper describe the GPT-4o classification differently (four categories in v1, five in v2), so results may differ by version. [Source](https://arxiv.org/html/2507.23159v2)

**Full-Duplex-Bench-v2 (Lin et al., arXiv 2510.07838; ACL 2026 short paper)**
- Multi-turn streaming framework with an automated examiner (Gemini-based) that enforces staged goals under Fast and Slow pacing. Four task families: Daily, Correction, Entity Tracking, Safety. Reports turn-taking fluency, multi-turn instruction following and task competence. [Source](https://arxiv.org/abs/2510.07838)
- Judge: gemini-2.5-flash-preview-09-2025, LLM-as-judge. [Source](https://arxiv.org/abs/2510.07838)
- Headline finding: systems get confused when people talk at the same time, struggle with corrections, and lose track of entities. Per secondary summary, systems evaluated include GPT-Realtime, Moshi and Freeze-Omni. The per-system numeric table was **not** retrieved. [Source](https://arxiv.org/abs/2510.07838)
- **[GAP]** FDB-v2 numeric scores and metric definitions (the abstract page did not contain them; the HTML/PDF at arxiv.org/html/2510.07838v2 was not fetched).

**Talking Turns (Arora et al., arXiv 2503.01174; ICLR 2025)**
- Tasks: understanding (turn change, backchannel, interruption) and prediction (plus floor-taking interruption). Interaction metrics cover when the system speaks up, backchannels, interrupts, conveys turn willingness, and handles user interruptions. [Source](https://arxiv.org/html/2503.01174v1)
- Judge model trained on Switchboard (split 2000:300:138 by conversation); out-of-domain tests on Columbia Games and Fisher. ROC-AUC overall 92.0 (Switchboard), 91.5 (Columbia), 91.0 (Fisher). Per-class ranges: turn change 81.6-91.6, backchannel 83.3-94.0, interruption 91.3-92.6. [Source](https://arxiv.org/html/2503.01174v1)
- Judge agreement with human judgements: "mostly high consistency (>60%)" and "below 80% for many metrics", per-metric values in Fig. 3 and Table 7 (not extracted). [Source](https://arxiv.org/html/2503.01174v1)
- Interaction results (% of instances): human reference (in-domain) turn change 15.9, backchannel 0.30, interruption 0.4; Moshi AI-listener turn change 32.7, backchannel 0.01; cascaded 37.1 and 0.01. Moshi confusion-matrix rates: 2.09% false-positive interruptions, 2.21% false-negative turn changes. [Source](https://arxiv.org/html/2503.01174v1)
- Understanding and prediction accuracy: best turn-change prediction was Whisper+GPT-4o at 62.2% vs a supervised topline of 78.6%; several audio LMs were near chance (about 46-50%). [Source](https://arxiv.org/html/2503.01174v1)
- Sample caveats: user interruptions are only 0.1% of data, so conclusions are weak; backchannels are rare; the user study was about 4 h 05 min (Moshi) and 3 h 35 min (cascaded) across 11 speakers, mostly authors and colleagues. The paper flags this as a bias source. [Source](https://arxiv.org/html/2503.01174v1)
- Talking Turns' judge is trained on one corpus and may not generalise (critique raised in Full-Duplex-Bench). [Source](https://arxiv.org/pdf/2503.04721v3)

**MTR-DuplexBench (He Zhang et al., arXiv 2511.10262)**
- Multi-round benchmark. Metrics: success rate % (conversational features), GPT-4o score 0-5 (dialogue quality, rescaled; ground-truth dialogue averages 2.97), binary GPT-4o instruction-following success, and refusal rate for safety. [Source](https://arxiv.org/html/2511.10262v2)
- Single-feature success at round 1 / average over rounds 1-10. Smooth turn-taking: Moshi 73.00 / 57.40; Freeze-Omni 69.00 / 36.35; VocalNet 100 / 100; Cascaded 98.50 / 98.95. Interruption: Moshi 72.50 / 54.20; Freeze-Omni 76.00 / 56.64; VocalNet 100 / 100; Cascaded 99.50 / 96.33. Pause handling: Moshi 93.50 / 84.80; Freeze-Omni 89.00 / 68.45; VocalNet 100 / 100; Cascaded 100 / 100. Background speech: Moshi 53.00 / 25.70; Freeze-Omni 0.54 / 1.06; VocalNet and Cascaded 0.00. [Source](https://arxiv.org/html/2511.10262v2)
- Latency (s, round 1): smooth turn-taking Moshi 0.64, Freeze-Omni 0.61, VocalNet 1.18, Cascaded 9.57. [Source](https://arxiv.org/html/2511.10262v2)
- Combined-feature results show a collapse at four features (S+I+P+B): VocalNet 50.25 / 50.50, Cascaded 50.00 / 49.20, Moshi 53.50 / 37.55. [Source](https://arxiv.org/html/2511.10262v2)
- Dialogue quality GPT-score (rescaled): Moshi 3.13, Freeze-Omni 3.48, VocalNet 3.96, Cascaded 2.19. [Source](https://arxiv.org/html/2511.10262v2)
- Its comparison table (feature coverage only, no scores) marks Talking Turns as multi-round and conversational-feature but not dialogue quality, FD-Bench as multi-round, conversational-feature and dialogue-quality, and Full-Duplex-Bench v1 as conversational-feature and dialogue-quality (not multi-round). [Source](https://arxiv.org/html/2511.10262v2)
- No human validation and no LLM-judge agreement figures reported. GPT-4o is said to be conservative (citing Cui et al., 2025). Turn segmentation uses six GPT-4o runs with majority vote and no stability figures. [Source](https://arxiv.org/html/2511.10262v2)
- Internal inconsistency: text says refusal is "consistently at or above 90%", but Moshi values in Table 7 include 89.5 and 89.8. [Source](https://arxiv.org/html/2511.10262v2)

**Not researched in this pass (all [GAP])**
- FD-Bench (standalone paper), VoiceBench, URO-Bench, Big Bench Audio: scope and scores not retrieved.
- Published scores for GPT-realtime, Gemini Live (2.5/3 generation) and Sesame CSM on any current benchmark: not retrieved. The FDB v1.5 results above are for 2025 model versions.

### Inferences
- The shared metric set across FDB v1, v1.5 and Talking Turns (takeover/respond rate, resume rate, stop latency, backchannel JSD) is the most reusable basis for our turn-taking gate. These are the metrics to port, not the scores.
- Scenario sample sizes in FDB v1.5 (about 100-200 per scenario) are small. Confidence intervals on a success rate at n=100 are roughly +/-10 percentage points at p=0.5 [INFERENCE, normal approximation: 1.96 x sqrt(0.25/100) = 0.098]. Gates on single-scenario rates should use larger samples or pooled CIs.
- Several benchmarks rely on a GPT-4o or Gemini judge. Their numbers are therefore sensitive to judge model version (FDB-v2 explicitly pins a preview Gemini model). Gate thresholds must be re-calibrated when the judge changes.

### Gaps
- Published FDB-v2 numeric scores and metric definitions: not retrieved (fetch arxiv.org/html/2510.07838v2).
- Full FDB v1.5 results table and the full FDB v1 table with verified column mapping: fetched only as extracts; verify against PDFs before citing a cell.
- Vietnamese or any non-English version of these benchmarks: none found in this pass.

---

## Key Question 2: Turn-taking metrics: floor-transfer offset distributions in human talk (incl. cross-language, Vietnamese), overlap rate, interruption success

### Takeaway
The best-established cross-language number is Stivers et al. (2009): languages converge on minimal gaps between turns, and the cross-language spread in average gap is within about 250 ms. I could not verify the exact cross-language mean (a commonly quoted ~200 ms figure is not confirmed by any source I retrieved). No Vietnamese floor-transfer timing data was found.

### Cited Findings
- Stivers et al. (2009), PNAS 106(26): 10587-92, ten languages, covering traditional indigenous communities through major world languages. All languages avoid overlap and minimise silence between turns. [Source](https://pubmed.ncbi.nlm.nih.gov/19553212/)
- Average gap varies across languages within a range of about 250 ms of the cross-language mean. Denials are about 100-500 ms slower than confirmations, significant in 7 of 10 languages. [Source](https://www.nationalgeographic.com/science/phenomena/2009/06/19/pregnant-pauses-and-rapid-fire-how-do-different-cultures-take-turns-to-talk/) (secondary; primary PNAS page returned HTTP 403, see Gaps)
- Talking Turns defines an inter-pausal-unit boundary as silence over 200 ms, and uses 40 ms chunks. [Source](https://arxiv.org/html/2503.01174v1)
- Human reference share of gap/turn change in Talking Turns: in-domain 15.9% turn change, 0.4% interruption; out-of-domain 32.9% turn change. [Source](https://arxiv.org/html/2503.01174v1)
- Human-human interruption rate in Talking Turns is about 0.4% of instances, with 63.6% of those being floor-taking in-domain (60.8% OOD). [Source](https://arxiv.org/html/2503.01174v1)
- Full-Duplex-Bench v1.5 measures interruption stop latency and response latency using Silero-VAD. These are system timing metrics, not human baselines. [Source](https://arxiv.org/html/2507.23159v3)

### Inferences
- A practical human-baseline target for an end-of-turn gate can be taken from the human-human gap distribution in the target language. Since only the cross-language spread is sourced, a per-language human baseline must be measured on our own corpus. [INFERENCE]
- Overlap rate and interruption success have no sourced human baseline in this pass. The Talking Turns human reference (0.4% interruption) can serve as a sanity bound, but it is for in-domain English conversation. [INFERENCE]

### Gaps
- Exact PNAS cross-language mean gap (ms) and per-language table: PNAS page returned HTTP 403. Try the PMC full text (https://pmc.ncbi.nlm.nih.gov/articles/PMC2705608) for the actual figures.
- Vietnamese floor-transfer offset data: none found. Searches for Vietnamese turn-taking corpora were not run in this pass.
- Standard overlap-rate statistics from conversation analysis (for example, Levinson 2016 or Heldner and Edlund 2010 on pauses and gaps): not retrieved.

---

## Key Question 3: LLM-as-judge for spoken dialogue naturalness: rubrics, agreement with humans, known biases, audio-native judges

### Takeaway
Text-only or transcript-based LLM judges are the norm in current turn-taking benchmarks, and they have only partial human validation. The best-quantified audio-native result I found is SpeechJudge (2025): the strongest existing judge (Gemini-2.5-Flash) agreed with human preference less than 70% of the time, while a trained reward model reached about 77-79%. Judge agreement is an open problem and must be measured per gate.

### Cited Findings
- SpeechJudge (arXiv 2511.07931, v2): dataset of 99K speech pairs, annotated for intelligibility and naturalness preference (pairwise). Gemini-2.5-Flash agrees with humans on less than 70% of pairs. Bradley-Terry reward model 72.7% accuracy on SpeechJudge-Eval; SpeechJudge-GRM (Qwen2.5-Omni-7B base) 77.2%, 79.4% with inference-time scaling at @10. Authors say existing metrics and audio LLMs "struggle with this task". Annotator count and rater agreement not in the abstract. [Source](https://arxiv.org/abs/2511.07931)
- AudioJudge (arXiv 2507.12705): studies large audio models as judges across speech quality and system-level human-preference simulation. Numbers not retrieved. [Source](https://arxiv.org/html/2507.12705v1)
- Audio-Aware LLMs as Judges for Speaking Styles (arXiv 2506.05984): reports Gemini-human agreement comparable to human-human agreement, for speaking styles (not naturalness specifically). Numbers not retrieved. [Source](https://arxiv.org/abs/2506.05984v1)
- GSRM (arXiv 2602.13891): reasoning-based speech naturalness reward model; reports model-human correlation approaching human inter-rater consistency. Numbers not retrieved. [Source](https://arxiv.org/html/2602.13891v1)
- "Beyond Naturalness" (arXiv 2608.09930): MOS predictors and audio-LLM judges under a basic naturalness prompt attend to different aspects of speech quality. [Source](https://arxiv.org/pdf/2608.09930)
- "Louder, Longer, Livelier" (arXiv 2609.36979): reports acoustic shortcuts and underspecified rationales in speech LLM judges. Details not retrieved. [Source](https://arxiv.org/pdf/2609.36979)
- Talking Turns judge agreement with humans: "mostly >60%", "below 80% for many metrics". [Source](https://arxiv.org/html/2503.01174v1)
- MTR-DuplexBench: GPT-4o tends to assign conservative scores; no judge-human agreement reported. [Source](https://arxiv.org/html/2511.10262v2)
- FDB-v2 uses a Gemini judge on ASR transcripts (FDB v1.5 evaluator uses transcripts only): transcript-only judging cannot hear prosody, backchannel tone or latency artefacts. [Source](https://arxiv.org/html/2507.23159v3)

### Inferences
- Transcript-only LLM judges measure content and timing, not naturalness. A naturalness rubric needs an audio-native judge or a human panel, and both need calibration.
- Known biases to test for (from the sources above): conservative scoring (MTR-DuplexBench), acoustic shortcuts (2609.36979), and non-alignment with MOS predictors (2608.09930). Position and length bias are not sourced here.

### Gaps
- Explicit naturalness rubric items used by any published judge: not retrieved.
- Judge agreement stats for AudioJudge and GSRM: not retrieved.
- Vietnamese LLM-judge validation: none found.

---

## Key Question 4: Human evaluation protocols: MOS vs CMOS vs MUSHRA vs pairwise preference; sample sizes; crowd vs expert; Vietnamese rater sourcing

### Takeaway
Pairwise preference (or CMOS, comparative MOS) is the best-supported choice for "is agent A more human than agent B" at release time. Absolute MOS is for quality floors. I found usable sample-size evidence only for crowdsourced P.808 data, and I could not retrieve a fixed minimum rater count from ITU-T P.808 or BS.1534 (MUSHRA). Vietnamese rater sourcing has no sourced guidance.

### Cited Findings
- P.808 crowdsourced testing framework (Interspeech 2020 DNS challenge): raters are qualified with hearing and environment tests and limited in the number of clips rated, to reduce fatigue. Rankings matched ITU Supplement 23 lab results with Spearman 0.90. No minimum rater count given in the snippet. [Source](https://arxiv.org/pdf/2005.13981)
- A 2020 study compares MOS from different numbers of crowd judgements against lab results (reliability vs judgement count). Abstract only retrieved. [Source](https://arxiv.org/abs/2003.11300v1)
- Crowdsourced CCR (comparison category rating) study: reference dataset P.863 dataset 401 had 192 lab votes per condition; crowd version averaged 217 valid votes per condition after cleansing. [Source](https://arxiv.org/pdf/2104.04371)
- CrossSpeech++ (arXiv 2412.20048): reports UTMOS, SECS and CER on 300 samples, MOS and SMOS on 50 clips. Example of typical sample sizes in TTS papers, not a recommendation. [Source](https://arxiv.org/pdf/2412.20048)
- SpeechJudge pairwise annotation (99K pairs) shows pairwise preference at scale is feasible, but annotator count not in the abstract. [Source](https://arxiv.org/abs/2511.07931)
- Talking Turns user study: 11 speakers, 3.5-4 hours total per system, mostly authors and colleagues; flagged as bias. [Source](https://arxiv.org/html/2503.01174v1)

### Inferences
- Sample-size arithmetic [INFERENCE, my calculation]: a one-sample binomial test of preference rate against 50% at alpha 0.05 and power 0.80, detecting a preference rate of 60%, needs about 195 judgements; detecting 55% needs about 780. For a CI half-width of +/-5 percentage points on a proportion near 0.5, about 385 judgements are needed; +/-10 pp needs about 97.
- Pairwise with paired raters and a per-rater random effect will need more than these numbers. Treat as lower bounds.
- Recommended structure (proposal): CMOS or pairwise preference for release comparisons, absolute MOS for floor checks, MUSHRA only for codec-level changes (not for agent conversations). Crowd raters for English; for Vietnamese, use a small panel of native speakers with conversational-speech experience, since P.808 qualification tests are English-oriented [INFERENCE].

### Gaps
- ITU-T P.808 and BS.1534 (MUSHRA) minimum rater and item counts: not retrieved (text of the recommendations was not accessible in this pass).
- Expert vs crowd agreement studies for conversational (not read-aloud) speech: not retrieved.
- Vietnamese crowd or panel sourcing options and quality data: not researched.

---

## Key Question 5: TTS likeness and naturalness metrics: SECS, UTMOS, DNSMOS, WER round trip, and thresholds used in papers

### Takeaway
The metrics are standard (SECS for speaker similarity, UTMOS and DNSMOS for predicted naturalness and quality, WER round-trip for intelligibility). I found no published accept/reject threshold for any of them, and recent work warns about score saturation and noise sensitivity. Thresholds should be set against our own human-rated reference set.

### Cited Findings
- UTMOS is an automatic MOS predictor widely used for its correlation with subjective scores; DNSMOS is a non-intrusive quality predictor originally for speech enhancement. A 2026 paper uses DNSMOS OVRL as primary metric for consistency across runs and length independence. [Source](https://arxiv.org/pdf/2603.10904)
- SECS = speaker embedding cosine similarity. [Source](https://arxiv.org/pdf/2412.20048)
- A 2026 paper notes objective metrics suffer from score saturation and sensitivity to evaluation noise, which bears on any fixed cut-off. [Source](https://arxiv.org/pdf/2603.24430)
- TTSDS2 benchmark: 20 systems in 14 languages; discusses how objective metrics compare with listening tests. [Source](https://arxiv.org/html/2506.19441v2)
- Position paper argues current TTS evaluation practices are inadequate, including reliance on single objective metrics. [Source](https://arxiv.org/html/2510.06927v2)

### Inferences
- A usable gate design is relative, not absolute: compare the candidate voice against the approved reference voice and a human-rated baseline set, rather than a universal SECS number.

### Gaps
- Published SECS, UTMOS or DNSMOS thresholds for pass/fail: none found in this pass (searched once; no paper with explicit thresholds was returned).
- WER round-trip thresholds: not retrieved.
- Vietnamese UTMOS/DNSMOS reliability: not checked. Both predictors are trained mainly on English data [INFERENCE, not verified in this pass].

---

## Key Question 6: How companies run regression gates for voice agents (simulated users, cassettes, Coval, Hamming, Cekura)

### Takeaway
Not researched in this pass. No vendor documentation was retrieved, so I can make no sourced claims about Coval, Hamming or Cekura.

### Cited Findings
- None retrieved.

### Gaps
- Coval, Hamming, Cekura, and any other voice-agent eval platform docs: not searched.
- Cassette (recorded-audio replay) test practice: not searched.
- Vendor-published pass thresholds: not retrieved.
- Recommended next step: fetch vendor docs directly, and check their definitions of latency, interruption and "naturalness" scores against FDB metric definitions before adopting any.

---

## Key Question 7: Proposed evaluation design (synthesis; thresholds are proposals)

### Takeaway
A three-layer gate fits the sourced evidence: (1) scripted turn-taking metrics using FDB-style definitions on recorded-audio cassettes, (2) an audio-native LLM-judge naturalness rubric calibrated against humans, and (3) a human pairwise preference check on a fixed sample at release. Every threshold below is a proposal, not a published value.

### Layer 1: Recorded-audio cassette tests (turn-taking)
- Scenarios from FDB v1.5: user interruption (respond rate, stop latency), user backchannel (resume rate), talking to others and background speech (resume rate, with uncertain allowed). [Source](https://arxiv.org/html/2507.23159v3)
- Plus Talking Turns and FDB v1 metrics: takeover rate on pauses, backchannel JSD against human timing, smooth turn-taking latency. [Source](https://arxiv.org/html/2503.04721v3)
- Sample size: aim for at least 200 items per scenario so that a 90% rate has roughly +/-4 pp CI [INFERENCE: 1.645 x sqrt(0.9 x 0.1 / 200) = 0.039]. FDB's own scenarios use 99-200 items, so this is a stretch goal rather than the published norm.
- Proposed gates (to be calibrated on our corpus): interruption respond rate at or above the human-measured floor; backchannel resume rate at or above 0.9; background speech and talking-to-others resume rate at or above 0.9 (uncertain allowed); stop latency p90 under a threshold set from the human baseline. The FDB v1.5 best system values (for example, GPT-4o interruption respond 0.78, backchannel resume 0.70 to 0.98 across systems) are the current published reference points [Source](https://arxiv.org/html/2507.23159v3).

### Layer 2: LLM-judge naturalness rubric
- Use an audio-native judge with a rubric covering: backchannel appropriateness, hesitation tolerance, interruption handling, prosody, and turn timing. Calibrate against at least 200 human-labelled pairs first. [INFERENCE from SpeechJudge sizes: the 99K dataset is the scale reference.]
- Gate on judge-human agreement, not on judge scores alone. The best published agreement is 77-79% pairwise (SpeechJudge-GRM); a gate that assumes judge accuracy above 80% is not supported by current evidence. [Source](https://arxiv.org/abs/2511.07931)
- Run with a second judge model or prompt variant to check for judge-version drift (FDB-v2 and MTR-DuplexBench both show dependence on judge model). [Source](https://arxiv.org/abs/2510.07838)

### Layer 3: Human pairwise preference
- Pairwise preference (CMOS-style) on a fixed release sample. Proposal: at least 195 judgements to detect a 60% preference against chance, and about 385 for a +/-5 pp CI on the preference rate [INFERENCE, from the binomial arithmetic in Key Question 4]. Use paired items per release, not pooled across versions.
- Raters: native English speakers for English; a native Vietnamese panel with conversational experience for Vietnamese. Qualify with a short test. Rate each item by at least 3 raters, and report inter-rater agreement [INFERENCE].
- Acceptance proposal: the new build should win or tie on at least the same proportion as the prior build within the CI. Do not gate on an absolute MOS number without a historical baseline.

### TTS voice likeness (separate gate)
- SECS, UTMOS/DNSMOS and round-trip WER as regression metrics against the approved reference voice. No published pass/fail thresholds were found, so set them from the human baseline set, and treat them as relative regressions. [Source](https://arxiv.org/pdf/2603.24430)

### Vietnamese and English parity
- Run the same cassette suite in both languages. Vietnamese floor-transfer norms and judge reliability are unverified, so expect a higher gap threshold for Vietnamese until a human baseline exists. [GAP]

### Conflicts and caveats
- FDB v1 and v1.5 GPT-4o classification categories differ between versions. Pin the version used.
- Talking Turns judge agreement (>60%, often under 80%) conflicts with the optimism of some 2025-2026 judge papers. Treat LLM-judge agreement as unproven until measured.
- MTR-DuplexBench says refusal is "at or above 90%", but its own table shows values below 90. Do not cite the claim without the table.
- Stivers 2009: one source's ~200 ms mean is not verified. Only the ~250 ms cross-language range is sourced.

### Gaps
- Regression-gate tooling and vendor practice (Coval, Hamming, Cekura): not researched.
- Published FDB-v2 scores, VoiceBench, URO-Bench, Big Bench Audio, FD-Bench: not researched.
- Vietnamese floor-transfer data, Vietnamese rater sourcing, Vietnamese judge validation: not found.
- P.808 and MUSHRA minimum counts: not retrieved.

---

## Source list (retrieved in this pass)
- https://arxiv.org/html/2503.04721v3 (Full-Duplex-Bench v1)
- https://arxiv.org/abs/2510.07838 (Full-Duplex-Bench-v2)
- https://arxiv.org/html/2507.23159v3 (Full-Duplex-Bench v1.5)
- https://arxiv.org/html/2507.23159v2 (v1.5, version comparison)
- https://arxiv.org/html/2503.01174v1 (Talking Turns)
- https://arxiv.org/html/2511.10262v2 (MTR-DuplexBench)
- https://pubmed.ncbi.nlm.nih.gov/19553212/ (Stivers et al. 2009, abstract)
- https://www.nationalgeographic.com/science/phenomena/2009/06/19/pregnant-pauses-and-rapid-fire-how-do-different-cultures-take-turns-to-talk/ (secondary, Stivers 2009)
- https://arxiv.org/abs/2511.07931 (SpeechJudge)
- https://arxiv.org/html/2507.12705v1 (AudioJudge, abstract only)
- https://arxiv.org/abs/2506.05984v1 (Audio-aware LLMs as judges, abstract only)
- https://arxiv.org/html/2602.13891v1 (GSRM, abstract only)
- https://arxiv.org/pdf/2608.09930 (Beyond Naturalness, abstract only)
- https://arxiv.org/pdf/2609.36979 (Louder, Longer, Livelier, abstract only)
- https://arxiv.org/pdf/2005.13981 (P.808 crowdsourcing, DNS challenge)
- https://arxiv.org/abs/2003.11300v1 (crowd judgement count study)
- https://arxiv.org/pdf/2104.04371 (CCR crowdsourcing)
- https://arxiv.org/pdf/2412.20048 (CrossSpeech++)
- https://arxiv.org/pdf/2603.10904 (LLM-based TTS fine-tuning, DNSMOS)
- https://arxiv.org/pdf/2603.24430 (zero-shot TTS evaluation, saturation)
- https://arxiv.org/html/2506.19441v2 (TTSDS2)
- https://arxiv.org/html/2510.06927v2 (TTS responsible evaluation position)
- https://arxiv.org/pdf/2503.04721v3 (FDB v1 critique of Talking Turns)

Not retrieved: PNAS full text (HTTP 403), PMC copy of Stivers 2009 (https://pmc.ncbi.nlm.nih.gov/articles/PMC2705608, not fetched), FDB-v2 HTML tables, vendor docs.
