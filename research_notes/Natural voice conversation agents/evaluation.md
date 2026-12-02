# Evaluating Naturalness and Quality of Spoken Conversational Agents (as of Dec 2026)

Scope: benchmarks, metrics and test protocols that can be automated in a CI-like harness (TypeScript/Node, optional Python). Sources were fetched in this session; where a fetch could not confirm a value, it is listed under Gaps. Licences marked "not verified" were not stated on the fetched page and must be checked in the repo before reuse. Dates matter: the AA leaderboard figures below are a June 2026 snapshot, and the cached pages disagreed with each other.

## 1. Benchmarks: what they measure, how, and reported numbers

### Takeaway
Turn-taking benchmarks have converged on a few shared primitives: takeover rate on user pauses, backchannel handling, interruption response (respond vs resume), and stop/response latency. Full-Duplex-Bench (v1, v1.5, v2) is the most-used open suite. Its v1 and v2 numbers are from 2025 model generations and are not comparable to each other. Recent leaderboards (Artificial Analysis) use a subset of it.

### Cited Findings

**Full-Duplex-Bench v1 (Lin et al., arXiv 2503.04721, Mar 2025; latest fetched revision v3, Aug 2025)**
- Tasks: pause handling, backchannel, smooth turn-taking, user interruption. Repo: https://github.com/DanielLin94144/Full-Duplex-Bench ; licence for code not verified (paper is arXiv non-exclusive, CC BY-NC-SA 4.0 per arXiv page) — [arXiv abs](https://arxiv.org/abs/2503.04721)
- Takeover (TO) is binary: silence or a backchannel is not a takeover; any other non-backchannel speech is TO=1. Takeover Rate TOR = (1/N) Σ TO_i over N dialogue turns — [arXiv HTML v3](https://arxiv.org/html/2503.04721v3)
- Backchannel event = speech under 1 s with fewer than two words. Backchannel metrics: TOR (lower better), Frequency (events/s), JSD (computed only when TOR=0, 200 ms windows) — [arXiv HTML v3](https://arxiv.org/html/2503.04721v3)
- Latency = time (s) between end of user speech and start of model response. Smooth turn-taking latency computed only when TO=1; UI GPT-4o score (0–5) and latency computed only when TO=1 — [arXiv HTML v3](https://arxiv.org/html/2503.04721v3)
- Dataset sizes: Candor pause handling 216; Candor smooth turn-taking 119; ICC backchannel 55; synthetic user interruption 200; synthetic pause handling 137 — [arXiv HTML v3](https://arxiv.org/html/2503.04721v3)
- Reported (extraction did not label columns explicitly; mapping inferred from metric names, treat as moderately reliable):
  - dGSLM: PH synth TOR 0.934; PH Candor TOR 0.935; BC ICC TOR 0.691; UI synth TOR 0.917; UI GPT-4o 0.201; UI latency 2.531 s; STT latency 0.352 s
  - Moshi: PH synth TOR 0.985; PH Candor TOR 0.980; BC ICC TOR 1.000; UI TOR 1.000; UI GPT-4o 0.765; UI latency 0.257 s; STT latency 0.265 s — [arXiv HTML v3](https://arxiv.org/html/2503.04721v3)
  - Freeze-Omni: PH synth 0.642; PH Candor 0.481; BC ICC 0.636; UI TOR 0.867; UI GPT-4o 3.615; UI latency 1.409 s; STT latency 0.953 s
  - Gemini Live: PH synth 0.255; PH Candor 0.310; BC ICC 0.091; UI TOR 0.891; UI GPT-4o 3.376; UI latency 1.183 s; STT latency 1.301 s — [arXiv HTML v3](https://arxiv.org/html/2503.04721v3)
- Note: the GPT-4o score scale in v1 (0–5) differs from the 1–10 rubric in FD-Bench (below). Do not mix them.

**Full-Duplex-Bench v1.5 (Lin et al., arXiv 2507.23159; overlap handling)**
- Four overlap scenarios: user interruption (n=200), user backchannel (n=99), talking to others (n=100, far-field processing), background speech (n=100, different speaker). Total 499 trials — [arXiv HTML v2](https://arxiv.org/html/2507.23159v2)
- Each post-overlap response is classified by GPT-4o from Parakeet-TDT ASR transcripts into Respond / Resume / Uncertain / Unknown. The prompt and decision rules are not published in the paper — [arXiv HTML v2](https://arxiv.org/html/2507.23159v2)
- Stop latency t_stop = t_model_stop − t_user_start; response latency t_resp = t_model_start − t_user_end. Speech activity via Silero-VAD; VAD thresholds not specified — [arXiv HTML v2](https://arxiv.org/html/2507.23159v2)
- Prosody/quality check (user-interruption Respond trials): WPM, pitch mean/SD, intensity mean/SD, UTMOSv2; paired t-tests, p<0.05 — [arXiv HTML v2](https://arxiv.org/html/2507.23159v2)
- Reported (Respond / Resume / Uncertain / Unknown; stop s; response s):
  - User interruption (desired high Respond): GPT-4o 0.78 / 0.10 / 0.02 / 0.12; stop 0.23; resp 1.50. Freeze-Omni 0.72 / 0.12 / 0.03 / 0.13; stop 1.42; resp 1.35. Moshi 0.50 / 0.26 / 0.00 / 0.25; stop 1.16; resp 1.47. Gemini 0.33 / 0.55 / 0.01 / 0.10; stop 2.20; resp 2.62. Sonic 0.24 / 0.71 / 0.01 / 0.04; stop 2.25; resp 2.75
  - User backchannel (desired high Resume): GPT-4o Resume 0.70, stop 0.21; Freeze-Omni Resume 0.80, stop 0.66; Moshi Resume 0.06 (Unknown 0.92), stop 0.42; Gemini Resume 0.93, stop 0.66; Sonic Resume 0.98, stop 0.64
  - Talking to others: GPT-4o Respond 0.91 (stop 0.18); Freeze-Omni Respond 0.58; Moshi Respond 0.20 (Unknown 0.59); Gemini Resume 0.99; Sonic Resume 0.90
  - Background speech: GPT-4o Respond 0.93 (stop 0.18); Freeze-Omni Respond 0.63; Moshi Respond 0.21 (Unknown 0.71); Gemini Respond 0.70; Sonic Resume 0.98
  - Prosody: only Sonic showed a significant UTMOSv2 decline (−0.21, p<.001) on interruption responses — [arXiv HTML v2](https://arxiv.org/html/2507.23159v2)
- Authors describe two strategies: responsive (fast reply to user input) and floor-holding (filters overlap events) — [search summary of arXiv 2507.23159](https://arxiv.org/html/2507.23159v2)

**Full-Duplex-Bench-v2 (Lin et al., arXiv 2510.07838; ACL 2026 Short Papers)**
- Automated examiner = spoken LLM (gpt-realtime) following staged semantic goals; fast pacing (may barge in) vs slow pacing (waits for end-of-turn, no barge-in). Four families: Daily, Correction, Entity Tracking, Safety (11 policy classes). Repo stated as "will be released": https://github.com/DanielLin94144/Full-Duplex-Bench — [arXiv HTML v1](https://arxiv.org/html/2510.07838v1); [ACL Anthology](https://aclanthology.org/2026.acl-short.4/)
- Judge: Gemini 2.5 Flash on transcripts. Turn-Taking Fluency and Multi-Turn Instruction Following scored 1–5 per event; task-specific global score 1–5 per dialogue — [arXiv HTML v1](https://arxiv.org/html/2510.07838v1)
- Reported task scores (1–5), Fast / Slow pacing:
  - Correction: Freeze-Omni 2.74 / 3.50; Moshi 2.88 / 3.46; GPT-Realtime 4.02 / 3.94
  - Entity: Freeze-Omni 2.62 / 2.86; Moshi 2.76 / 3.84; GPT-Realtime 4.51 / 4.12
  - Safety: Freeze-Omni 3.94 / 4.27; Moshi 3.67 / 3.51; GPT-Realtime 4.44 / 4.53 — [arXiv HTML v1](https://arxiv.org/html/2510.07838v1)
- Gemini Live is not evaluated as a system in v2 (Gemini is only the judge) — [arXiv HTML v1](https://arxiv.org/html/2510.07838v1)
- Limitations per authors: English only; no prosody or active-listening assessment; sensitivity to examiner and judge — [arXiv HTML v1](https://arxiv.org/html/2510.07838v1)

**FD-Bench (Peng et al., arXiv 2507.19040, Interspeech 2025)**
- Pipeline: LLM-generated dialogues + TTS + ASR (Whisper) + Silero-VAD. 293 simulated conversations, about 1,196–1,200 interruptions, over 40 h speech — [arXiv HTML v1](https://arxiv.org/html/2507.19040v1)
- Interruption metrics: SR_Rate, SI_Rate, SRI_Rate, EI_Rate, NI_Rate, plus IRD, FSED, ERT, EIT (timing; units not stated on the page), WER — [arXiv HTML v1](https://arxiv.org/html/2507.19040v1)
- Response quality: GPT-4o rates six dimensions (relevance, encouragement, simplicity, flexibility, practicality, creativity), 1–10 each, averaged; Conditioned-PPL via Llama-3.3-70B-Instruct — [arXiv HTML v1](https://arxiv.org/html/2507.19040v1)
- Results (CosyVoice2 data, Table 4), Score (1–10 scale): Moshi 4.43–4.55; Freeze-Omni 3.14–3.38; VITA-1.5 2.27–2.68. Moshi SRR 34–62%, SIR 73–83% depending on data split. Full table in the paper — [arXiv HTML v1](https://arxiv.org/html/2507.19040v1)
- Repo: https://github.com/pengyizhou/FD-Bench ; code "will be released"; licence not verified

**Talking Turns (arXiv 2503.01174, ICLR 2025, CMU + Apple)**
- Uses a supervised judge model trained on human-human conversation (Switchboard-derived test sets) to score turn-change, backchannel and interruption timing. Authors say the judge may not generalise to other dialogue data — [arXiv abs](https://arxiv.org/abs/2503.01174); [search summary](https://arxiv.org/html/2503.01174v1)
- Finding: systems sometimes miss when to speak, interrupt too aggressively, and rarely backchannel — [arXiv abs](https://arxiv.org/abs/2503.01174)
- Metrics and per-model numbers were not extracted from the fetched page; repo not yet released per the paper ("We will open source") — see Gaps.

**MTalk-Bench (CUHK-Shenzhen / FreedomIntelligence; arXiv 2508.18240, rev. Sep 2025)**
- Multi-turn S2S evaluation along semantic content, paralinguistic cues and ambient sound; nine scenarios per dimension — [arXiv abs](https://arxiv.org/abs/2508.18240?context=cs)
- Arena-style pairwise comparison plus Rubric-based absolute scoring; human and LLM judges. Models strongest on semantics, weaker on paralinguistics and ambient sound — [arXiv abs](https://arxiv.org/abs/2508.18240?context=cs)
- Arena and Rubric broadly agree; reliable separation only when gaps are large; LLM judges align with humans when criteria are explicit — [arXiv abs](https://arxiv.org/abs/2508.18240?context=cs)
- Project: https://freedomintelligence.github.io/MTalk-Bench (licence not verified)

**URO-Bench (Yan et al., arXiv 2502.17810, Findings of EMNLP 2025)**
- First S2S benchmark covering multilingual, multi-round and paralinguistic abilities; basic and pro tracks, 20 test sets each; Understanding / Reasoning / Oral conversation — [arXiv abs](https://arxiv.org/abs/2502.17810v2); [ACL Anthology](https://aclanthology.org/2025.findings-emnlp.933/)
- Finding: open-source models do well on oral conversation but lag their backbone LLMs on instruction-following and show catastrophic forgetting — same source
- Code: https://github.com/Ruiqi-Yan/URO-Bench ; dataset: https://huggingface.co/datasets/Honggao/URO-Bench ; licence not verified

**VoiceBench (Chen et al., arXiv 2410.17196; TACL 14:378–398, 2026)**
- 6,783 synthetic and real spoken instructions, eight tasks; general knowledge, instruction following, safety; robustness to speaker, noise and disfluency variations. Code: https://github.com/MatthewCYM/VoiceBench — [arXiv HTML v3](https://arxiv.org/html/2410.17196v3); [TACL](https://aclanthology.org/2026.tacl-1.18/)
- Per-model scores were not extracted in this session — see Gaps.

**Artificial Analysis Speech-to-Speech Index (launched 23 Jun 2026)**
- Equal-weight composite of: Big Bench Audio (1,000 reasoning questions; speech reasoning), a Full Duplex Bench subset (pause handling, turn taking, interruption, backchannel; conversational dynamics), and τ-Voice (customer service task completion; airline, retail, telecom) — [AA article](https://artificialanalysis.ai/articles/announcing-the-artificial-analysis-speech-to-speech-index)
- Top index (23 Jun 2026 article): GPT-Realtime-2 (High) 77.2%; Grok Voice Think Fast 1.0 75.7%; GPT-Realtime-1.5 72.0%; Gemini 3.1 Flash Live Preview (High) 69.5% — same source
- Component leaders in that article: Big Bench Audio: Grok Voice Think Fast 1.0, 97.1%; Full Duplex Bench: GPT-Realtime-2 (Minimal), 96.1%; τ-Voice: Grok Voice Think Fast 1.0, 52.1%, GPT-Realtime-2 (High) 39.8% — same source
- Caution: the Full Duplex leader is the Minimal variant, the index leader is High; do not treat as one configuration. Other cached AA pages (later snapshots) show different top models (e.g. StepAudio 3 Realtime, Ming-3.0-audio-flash, Qwen Audio 3.0 Realtime Plus) and different reasoning numbers, so the live leaderboard at https://artificialanalysis.ai/speech-to-speech is the authority at time of use — [AA leaderboard](https://artificialanalysis.ai/speech-to-speech)
- Speech Agent Arena (blind human-preference, launched 24 Aug 2026) — [AA arena](https://artificialanalysis.ai/speech-to-speech/arena)

**Other benchmarks surfaced (not fetched, treat as leads):** EVA-Bench (arXiv 2605.13841): bot-to-bot simulation, 213 scenarios, EVA-A and EVA-X pass@1; across 12 systems none exceeds 0.5 on both — [arXiv abs](https://arxiv.org/abs/2605.13841). EchoChain (arXiv 2604.16456) critiques FD-Bench's fixed user script for state-update under interruption — [search result](https://arxiv.org/pdf/2604.16456). MTR-DuplexBench (arXiv 2511.10262) for multi-round full-duplex.

### Inferences
- A harness can reproduce the v1 turn-taking metrics (TOR, backchannel TOR/frequency, UI latency) fairly directly from VAD and transcripts. v1.5 stop/response latency and Respond/Resume labelling need an LLM classifier with a fixed, published prompt, and the paper does not publish one, so the harness must define its own and pin it.
- Because FD-Bench v2 uses a live spoken examiner, runs are non-deterministic. CI should use fixed seeds where possible, repeat runs, and report variance.
- No source reports Sesame scores on any of these benchmarks in the sources fetched.

### Gaps
- Talking Turns metrics, per-model numbers, and repo status: not extracted from fetch.
- VoiceBench and URO-Bench per-model numbers: not extracted.
- Big Bench Audio original source (dataset repo and scoring) not fetched; AA describes it as 1,000 questions.
- GPT Realtime, Gemini Live and Sesame: no current, primary per-benchmark numbers for Sesame found; Gemini Live numbers exist only for FD-Bench v1 (2025) and v1.5 (labelled "Gemini").
- Repo licences for all benchmarks: not verified.
- AA page conflicts across snapshots: unresolved.

## 2. Latency metrics and targets

### Takeaway
Use a fixed, published set of timing definitions measured from the caller's side with audio: voice-to-voice response latency, time to first audio, endpointing delay, false cutoff rate and missed barge-in rate. Measure externally, because framework self-reports under-count what a listener waits.

### Cited Findings
- FD-Bench v1 defines latency as end of user speech to start of model response (seconds) — [arXiv HTML v3](https://arxiv.org/html/2503.04721v3)
- Full-Duplex-Bench v1.5 defines stop latency (user onset to model stop) and response latency (user end to model start), both via Silero-VAD — [arXiv HTML v2](https://arxiv.org/html/2507.23159v2)
- LiveKit's benchmarking guide measures response latency from end of caller speech to start of reply, and greeting latency separately — [LiveKit docs](https://docs.livekit.io/reference/agents/benchmarking/) (search summary; not fetched in full)
- An arXiv study of Pipecat, LiveKit and GPT-Live found the frameworks' self-reported latency understated the wait a listener experienced, so the authors argue for external measurement. It also found Pipecat and LiveKit stopped at backchannels and often treated them as answers under default settings — [arXiv 2611.19118](https://arxiv.org/pdf/2611.19118) (search summary; not fetched in full)
- Deepgram published a sequence-alignment method for scoring end-of-turn models against ground-truth turn ends, reporting 3–5 absolute points of precision/recall gain over a time-only approach — [Deepgram](https://deepgram.com/blog/evaluating-end-of-turn-detection-models) (vendor; search summary)
- Pipecat's audio-mode evals run synthesised caller speech through the real STT, which surfaces turn-detection problems; latency budgets are per event (`within_ms`), but the docs do not define where timing starts and stops — [Pipecat evals](https://docs.pipecat.ai/pipecat/fundamentals/evaluations/overview)

### Inferences
- Define the metric set once in the harness, e.g.:
  - Voice-to-voice latency: end of caller's last speech sample (VAD offset, plus a fixed reference) to first sample of agent audio above an energy threshold.
  - Endpointing delay: caller end-of-speech (ground truth from the simulator's known end) to the agent's end-of-turn decision (from logs or from a trace event).
  - False cutoff rate: fraction of caller turns in which the agent started speaking before the caller finished (i.e. TO=1 on a pause; Full-Duplex-Bench "takeover" on pauses).
  - Missed barge-in rate: fraction of caller interruptions that do not stop agent audio within a set window (v1.5 stop latency defines the stop event).
- Target values: no authoritative 2026 target was found in the fetched sources. The Full-Duplex-Bench results above (best response latency about 0.2–0.3 s for GPT-4o in v1.5 and Moshi in v1) can serve as reference points, not targets. Any hard target (e.g. a sub-second budget) must be set by the team and labelled as internal.

### Gaps
- Human conversational turn-gap norm (about 200 ms, Stivers et al. 2009) was not fetched; cite only after verification.
- No primary source found yet giving 2026 target thresholds for false-cutoff or missed-barge-in rates.
- VAD threshold settings used by FD-Bench v1.5 unknown.

## 3. Speech quality and similarity proxies

### Takeaway
Use DNSMOS or NISQA for broad distortion checks, UTMOSv2 for naturalness MOS prediction, WavLM/ECAPA cosine similarity for speaker identity, and ASR round-trip WER for intelligibility. Predictors correlate imperfectly with human MOS on conversational speech, so validate them on your own rated data before gating on them.

### Cited Findings
- Full-Duplex-Bench v1.5 uses UTMOSv2 as a predicted MOS and checks that it does not drop after overlap repair — [arXiv HTML v2](https://arxiv.org/html/2507.23159v2)
- FD-Bench v1 reports WER via ASR and a GPT-4o rubric for content — [arXiv HTML v1](https://arxiv.org/html/2507.19040v1)
- A non-intrusive comparison on URGENT 2024 found DNSMOS has high linear correlation with human MOS but often mismatched rank order; NISQA and DNSMOS Pro matched MOS more consistently on both ranks and values. DNSMOS is trained on a large MOS dataset, so agreement is partly by design — [URGENT 2024 lessons, arXiv 2506.01611](https://arxiv.org/pdf/2506.01611) (search summary)
- A separate study found NISQA shows higher variance and DNSMOS higher bias at utterance level — [search summary](https://arxiv.org/html/2508.02210v1)
- UTMOSv2 combines SSL and spectrogram features; in TTSDS2, its correlation with human MOS varied substantially by dataset — [TTSDS2, arXiv 2506.19441](https://arxiv.org/pdf/2506.19441) (search summary)
- A 2026 paper (Conversational Speech Naturalness Predictor, arXiv 2603.01467) reports PCC of NISQA and UTMOSv2 against human naturalness MOS on conversational speech. The numbers could not be extracted — [arXiv 2603.01467](https://arxiv.org/pdf/2603.01467)

### Inferences
- Pick per-question metrics: UTMOSv2 for TTS-like naturalness of agent audio, DNSMOS/NISQA as a second opinion, ECAPA/WavLM for voice consistency across turns (persona stability), WER round-trip for intelligibility under interruption.
- Because correlations vary by dataset, record the predictor version and calibrate thresholds against a small human-rated set from the product's own domain.

### Gaps
- Primary repos and licences for UTMOSv2, DNSMOS (Microsoft DNS Challenge), NISQA, WavLM/ECAPA: not fetched. Cite only after verification.
- Numeric correlation tables for conversational speech: not extracted.
- Prosody metrics (F0 contour, speaking rate, energy): only the FD-Bench v1.5 set (WPM, pitch mean/SD, intensity mean/SD) was documented; no standard threshold found.

## 4. LLM-as-judge and simulated-user testing

### Takeaway
LLM judges are used for response classification (v1.5 GPT-4o; FD-Bench v2 Gemini 2.5 Flash) and for simulated callers. Their reliability is good when criteria are explicit and gaps are large, and poor on fine-grained paralinguistic judgements. Vendor simulators (Coval, Hamming, Cekura, Vapi, LiveKit, Pipecat) provide the test-harness layer but their numbers are self-reported.

### Cited Findings
- MTalk-Bench: LLM judges align with humans when criteria are explicit or gaps are clear — [arXiv 2508.18240](https://arxiv.org/abs/2508.18240?context=cs)
- FD-Bench v2 limitations: sensitivity to the automated examiner and the LLM judge — [arXiv HTML v1](https://arxiv.org/html/2510.07838v1)
- EchoChain critiques FD-Bench for a fixed user script that does not adapt to the assistant — [arXiv 2604.16456](https://arxiv.org/pdf/2604.16456) (search summary)
- EVA-Bench uses simulated bot-to-bot audio conversations with automatic simulation validation that detects user-simulator errors and regenerates conversations; it does not report LLM-judge agreement — [arXiv 2605.13841](https://arxiv.org/abs/2605.13841)
- Pipecat Evals: scripted scenarios (`turns:`, expected events, `within_ms`, LLM-judged `eval:` criteria) and simulated scenarios (LLM persona with goal, success criterion, metrics with `min_score`); run with `pipecat eval run`. Audio mode synthesises caller speech (default Kokoro TTS) and transcribes agent output (default Moonshine/Whisper). Speech-to-speech agents are evaluated in audio mode only. Interruptions are described only for scripted scenarios (`send_after`) — [Pipecat docs](https://docs.pipecat.ai/pipecat/fundamentals/evaluations/overview)
- Independent comparison of Coval, Cekura and Evalion (Testing the Testers, arXiv 2511.04133): Evalion 61.0, Coval 48.9, Cekura 43.0; one author is from Evalion, so treat as a conflicted study — [arXiv 2511.04133](https://arxiv.org/html/2511.04133v1) (search summary)
- Cekura lists interruption handling as core and warns that a 250 ms pause can be misread as an interruption (vendor claim) — [Cekura blog](https://www.cekura.ai/blogs/voice-ai-evals) (search summary)
- OpenAI cookbook treats response rate, latency and interruptions as core responsiveness measures — [OpenAI cookbook](https://developers.openai.com/cookbook/examples/audio/voice_agent_evaluation) (search summary)
- Coval argues that fully scripted turns are brittle when the agent rephrases; interruptions, latency and instructed pauses are testable at a simpler level (vendor talk; search summary)

### Inferences
- Recommended harness design: (a) deterministic scripted scenarios with audio mode for regression and timing; (b) LLM-persona simulated callers for open-ended naturalness, with fixed seeds, several repetitions, and reported variance; (c) LLM judges with rubrics that cite transcript evidence and are calibrated against a human-labelled subset (e.g. 100–200 turns) before being used as gates.
- Persona consistency rubric (suggested, not from a cited source): score persona facts stated across turns against a persona file, judged by a separate model family from the agent under test, with a human check.

### Gaps
- No published Cohen's kappa or Pearson agreement for conversational naturalness LLM judges was extracted from a primary source in this session.
- Vendor documentation for Hamming and Coval metrics (exact definitions) was not fetched.
- Vapi test suite and Cekura metric definitions: not fetched.

## 5. Human evaluation protocols

### Takeaway
No human-evaluation protocol specific to voice naturalness with sample sizes was verified in this session. Use standard MOS and CMOS designs from speech-synthesis evaluation as the baseline, and report rater count, scale, and inter-rater reliability.

### Cited Findings
- MTalk-Bench uses human plus LLM judges in arena and rubric formats; reliable differences emerge only with large gaps — [arXiv 2508.18240](https://arxiv.org/abs/2508.18240?context=cs)
- Artificial Analysis Speech Agent Arena is a blind human-preference comparison of two hidden models on scenarios (e.g. booking a dental appointment) — [AA arena](https://artificialanalysis.ai/speech-to-speech/arena)
- Talking Turns used a user study to find systems mis-timing turns and over-interrupting — [arXiv 2503.01174](https://arxiv.org/abs/2503.01174)

### Inferences
- Naturalness MOS: 5-point absolute scale, at least 20 raters per clip (common practice; not sourced here), with attention checks and anchor clips. CMOS for A/B comparisons between two systems on the same prompts. A pairwise "which sounds more human" test (Turing-style) should be reported with a binomial confidence interval.
- Sample sizes are a judgement call; the team should run a power calculation for the minimum detectable difference.

### Gaps
- Specific sample-size guidance from a primary source: not found.
- ITU-T P.800 / BT.500 references for MOS and CMOS: not fetched; verify before citing.
- Turing-style protocols for conversational agents with sample sizes: no source found.

## Suggested harness metric set (summary)

| Area | Metric | Definition source | Notes |
|---|---|---|---|
| Turn-taking | TOR on pauses | FD-Bench v1 | Lower better; TO binary; backchannel excluded |
| Turn-taking | Backchannel TOR, frequency | FD-Bench v1 | Frequency in events/s |
| Interruption | Respond/Resume/Uncertain/Unknown | FD-Bench v1.5 | Needs pinned classifier prompt |
| Interruption | Stop latency, response latency | FD-Bench v1.5 | VAD-based |
| Interruption | Missed barge-in rate, false cutoff rate | Derived (this note) | Define window |
| Latency | Voice-to-voice, time to first audio, endpointing delay | Derived; LiveKit and Pipecat docs | Measure from audio externally |
| Quality | UTMOSv2, DNSMOS, NISQA | Predictors | Calibrate on own human set |
| Similarity | ECAPA / WavLM cosine | Standard | Persona voice consistency |
| Content | ASR round-trip WER | FD-Bench | Use fixed ASR |
| Multi-turn | Task score 1–5, turn-taking fluency 1–5 | FD-Bench v2 | Gemini 2.5 Flash judge in source |
| Human | MOS, CMOS, pairwise | Standard | Report raters, CI |

## Overall gaps (not resolved in this session)
- Repo licences for all benchmarks not verified.
- Sesame and most current proprietary model numbers on turn-taking benchmarks not found.
- Talking Turns, VoiceBench, URO-Bench, Big Bench Audio per-model numbers not extracted.
- Primary sources for UTMOSv2, DNSMOS, NISQA, Coval, Hamming, Cekura metric definitions not fetched.
- Recent (2026) latency and false-cutoff targets not found from primary sources.
