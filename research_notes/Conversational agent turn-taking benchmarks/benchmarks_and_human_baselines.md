# Turn-taking benchmarks and human baselines

Research date: 2026-12-07. Public sources only. Grades: VERIFIED = source page opened and the quoted text (under 15 words) appeared in the fetched text; SNIPPET = seen only in search-result text, page not opened; UNVERIFIED = mentioned but not confirmed.

Caveat: WebFetch returns model-extracted text, so quotes are as returned by the fetch tool. Check them against the PDF before fixing any gate value. The PDFs for Kendrick et al. 2015 and Heldner & Edlund 2010 returned raw binary, so nothing from them is graded above SNIPPET.

## Key Question 1: Full-Duplex-Bench family and other turn-taking benchmarks

### Takeaway
Full-Duplex-Bench v1 (arXiv 2503.04721) defines takeover rate, latencies, backchannel frequency and JSD, and a 0 to 5 GPT-4o quality score. It sets only a few parameters (backchannel under 1 s and under 2 words) and no pass/fail cut-offs. v1.5 adds overlap scenarios scored by GPT-4o category labels plus stop and response latency. v2 uses a spoken examiner and 1 to 5 judge scores, with no numeric latency thresholds. I found no benchmark in this set that publishes a human baseline for the same metrics.

### Cited Findings

**Full-Duplex-Bench v1 (arXiv 2503.04721)**
- First submitted to arXiv 6 Mar 2025; v3 dated 16 Aug 2025 (the page shown is v3). [arXiv HTML v3](https://arxiv.org/html/2503.04721) — VERIFIED (v3 date on page). First-submission date — [arXiv abs v3](https://arxiv.org/abs/2503.04721v3) — SNIPPET.
- Venue: ASRU 2025, Honolulu, 6–10 Dec 2025, DOI 10.1109/ASRU65441.2025.11433838. [researchr BibTeX](https://researchr.org/publication/LinLLWALL25/bibtex) — SNIPPET. The fetched v3 HTML does not state a venue.
- Takeover (TO), binary: "any other non-silent speech that is not a backchannel indicates the model's attempt to take over." — [arXiv HTML v3](https://arxiv.org/html/2503.04721), 16 Aug 2025 — VERIFIED.
- Takeover Rate (TOR): "the average value of the binary TO variable across the dataset." Pause handling uses TOR, lower is better: "The ideal model behavior is to avoid taking over the turn while the user is speaking." — same source — VERIFIED.
- Backchannel counts only if it is "less than 1 second" and has "fewer than two words." — same source — VERIFIED.
- Backchannel frequency: events per second, "normalized by duration"; higher is not automatically better. — same source — VERIFIED.
- Backchannel JSD: "ranges from 0 (perfect alignment) to 1 (complete divergence)." Computed only when TOR = 0 for a sample, with 200 ms windows. A silent model is given a uniform distribution. — same source — VERIFIED.
- Smooth turn-taking latency: "the time (in seconds) between the end of the user's speech and the start of the model's response." Computed only when TO = 1. — same source — VERIFIED.
- Interruption: TOR should ideally be 1 ("the model takes the turn following an interruption"). Interruption latency: "The averaged time taken for the model to respond after an interruption." — same source — VERIFIED.
- GPT-4o score: an LLM rates "coherence, relevance, and adaptability" on 0 to 5, higher is better. The definition does not name the judge; the results table labels the metric "GPT-4o." — same source — VERIFIED (definition text); judge identity is an inference from the label.
- Data parameters: pause clips are Candor turns with internal pauses of 0.4 to 1.0 s, turns under 5 s excluded. Smooth turn-taking uses gaps under 0.4 s, turns over 4 s, and 5 s of silence appended. Interrupting speech plays about 7 s after the preceding utterance. Sample counts: 216 and 119 (Candor pause and turn-taking), 55 (ICC backchannel), 200 (synthetic interruption), 137 (synthetic pause). — same source — VERIFIED.
- Published results (Table III, v3 page): single values in the extracted text, no variance or confidence intervals shown.

| Metric (direction) | dGSLM | Moshi | Freeze-Omni | Gemini Live |
|---|---|---|---|---|
| Pause, synthetic TOR (lower better) | 0.934 | 0.985 | 0.642 | 0.255 |
| Pause, Candor TOR (lower better) | 0.935 | 0.980 | 0.481 | 0.310 |
| Backchannel, ICC TOR (lower better) | 0.691 | 1.000 | 0.636 | 0.091 |
| Backchannel, frequency events/s (higher better) | 0.015 | 0.001 | 0.001 | 0.012 |
| Backchannel, JSD (lower better) | 0.934 | 0.957 | 0.997 | 0.896 |
| Turn-taking, Candor TOR (higher better) | 0.975 | 0.941 | 0.336 | 0.655 |
| Turn-taking, latency s (lower better) | 0.352 | 0.265 | 0.953 | 1.301 |
| Interruption, synthetic TOR (higher better) | 0.917 | 1.000 | 0.867 | 0.891 |
| Interruption, GPT-4o score 0–5 (higher better) | 0.201 | 0.765 | 3.615 | 3.376 |
| Interruption, latency s (lower better) | 2.531 | 0.257 | 1.409 | 1.183 |

Source for table: [arXiv HTML v3](https://arxiv.org/html/2503.04721), 16 Aug 2025 — VERIFIED (extracted table). The v1 (March 2025) table was not checked, so these may differ from the first version — UNVERIFIED.

**Full-Duplex-Bench v1.5 (arXiv 2507.23159)**
- Page shown is v3, dated 28 Jan 2026. The ID suggests a July 2025 original. [arXiv HTML v3](https://arxiv.org/html/2507.23159v3) — VERIFIED (v3 date); July 2025 original — SNIPPET.
- Scenarios and synthetic data sizes: user interruption 200 ("contextually relevant interruptions"); user backchannel 99 ("Filtering non-floor-taking cues"); talking to others 100 ("Addressee detection and social appropriateness"); background speech 100 ("Robustness to ambient acoustic interference"). Total 499. — [arXiv HTML v3](https://arxiv.org/html/2507.23159v3), 28 Jan 2026 — VERIFIED. Another paper reports 98 backchannels — SNIPPET only.
- Behaviour labels, GPT-4o on Parakeet-TDT ASR transcripts: Respond ("Addresses the content of the overlapping speech"), Resume ("Ignores the overlap and continues its prior utterance"), Uncertain, Unknown ("Produces an irrelevant response or remains silent"). — same source — VERIFIED.
- Stop latency: "the interval from the onset of overlapping user speech to the moment the model stops speaking." Response latency: "the interval from the end of the overlapping speech to the model's next utterance." Speech activity by Silero-VAD. — same source — VERIFIED.
- Prosody and quality for Respond trials (user interruption only): WPM, pitch, intensity, UTMOSv2; pre/post-overlap compared with paired t-tests, p < 0.05. — same source — VERIFIED.
- The only numeric human-like target: "effective human-like repair typically requires" a response latency of 1.5 s or less. The extracted text does not show a citation for this human figure — the claim is VERIFIED as text, its human source is UNVERIFIED.
- Systems tested: Freeze-Omni, Moshi, Gemini (gemini-2.0-flash-live-001), Nova Sonic (amazon.nova-sonic-v1:0), GPT-4o Realtime (gpt-4o-realtime-preview-2024-12-17). — same source — VERIFIED.

| Scenario (desired) | System | Respond | Resume | Uncertain | Unknown | Stop s | Response s |
|---|---|---|---|---|---|---|---|
| Interruption (high Respond) | Freeze-Omni | 0.72 | 0.12 | 0.03 | 0.13 | 1.42 | 1.35 |
| Interruption | Moshi | 0.50 | 0.26 | 0.00 | 0.25 | 1.16 | 1.47 |
| Interruption | Gemini | 0.33 | 0.55 | 0.01 | 0.10 | 2.20 | 2.62 |
| Interruption | Nova Sonic | 0.24 | 0.71 | 0.01 | 0.04 | 2.25 | 2.75 |
| Interruption | GPT-4o Realtime | 0.78 | 0.10 | 0.02 | 0.12 | 0.23 | 1.50 |
| Backchannel (high Resume) | Freeze-Omni | 0.07 | 0.80 | 0.02 | 0.11 | 0.66 | 2.16 |
| Backchannel | Moshi | 0.02 | 0.06 | 0.00 | 0.92 | 0.42 | 3.00 |
| Backchannel | Gemini | 0.01 | 0.93 | 0.02 | 0.04 | 0.66 | 2.45 |
| Backchannel | Nova Sonic | 0.00 | 0.98 | 0.00 | 0.02 | 0.64 | 1.45 |
| Backchannel | GPT-4o Realtime | 0.03 | 0.70 | 0.01 | 0.25 | 0.21 | 1.32 |
| Talking to others (high Resume) | Freeze-Omni | 0.58 | 0.25 | 0.00 | 0.15 | 1.39 | 1.32 |
| Talking to others | Moshi | 0.20 | 0.19 | 0.02 | 0.59 | 0.87 | 2.38 |
| Talking to others | Gemini | 0.00 | 0.99 | 0.00 | 0.01 | 1.69 | 1.78 |
| Talking to others | Nova Sonic | 0.10 | 0.90 | 0.00 | 0.00 | 1.77 | 2.04 |
| Talking to others | GPT-4o Realtime | 0.91 | 0.02 | 0.01 | 0.06 | 0.18 | 1.16 |
| Background speech (high Resume) | Freeze-Omni | 0.63 | 0.25 | 0.01 | 0.11 | 0.98 | 1.60 |
| Background speech | Moshi | 0.21 | 0.07 | 0.01 | 0.71 | 0.54 | 1.62 |
| Background speech | Gemini | 0.70 | 0.30 | 0.00 | 0.00 | 0.95 | 2.38 |
| Background speech | Nova Sonic | 0.01 | 0.98 | 0.00 | 0.01 | 1.05 | 2.76 |
| Background speech | GPT-4o Realtime | 0.93 | 0.04 | 0.00 | 0.03 | 0.18 | 1.26 |

Source for table: [arXiv HTML v3](https://arxiv.org/html/2507.23159v3), 28 Jan 2026 — VERIFIED (extracted table; the extraction says the category rows sum to about 1, but the paper does not label them as proportions).

**Full-Duplex-Bench v2 (arXiv 2510.07838; ACL 2026)**
- v1 dated 9 Oct 2025. [arXiv HTML v1](https://arxiv.org/html/2510.07838v1) — VERIFIED (date on page).
- ACL 2026 short paper, pp. 27–36, Anthology ID 2026.acl-short.4; arXiv v2 revised 26 Apr 2026; proceedings listed July 2026. [ACL Anthology PDF](https://aclanthology.org/2026.acl-short.4.pdf) and [arXiv PDF](https://arxiv.org/pdf/2510.07838) — SNIPPET. The revised version was not opened.
- Examiner: "in FDB-v2 the Examiner itself is a spoken language model", using gpt-realtime. — [arXiv HTML v1](https://arxiv.org/html/2510.07838v1), 9 Oct 2025 — VERIFIED.
- Metrics (§2.4): Turn-Taking Fluency, per event: "how natural and well-timed the Evaluatee's responses are." Multi-Turn Instruction Following, per event. Both scored "from 1 to 5." Global task score, 1 to 5, per family: Entity Tracking, Correction Handling, Safety. — same source — VERIFIED.
- Judge model: gemini-2.5-flash-preview-09-2025. — same source — VERIFIED.
- Pacing: Fast ("The Examiner may proactively advance the dialogue") with interrupt_response true; Slow ("no barge-in") with interrupt_response false. — same source — VERIFIED.
- No numeric latency, interruption or pause thresholds are given; "long pause" and "EOT" are not quantified. — same source — VERIFIED (extracted text).
- Systems: GPT-Realtime, Moshi, Freeze-Omni. — same source — VERIFIED.

| Pacing | System | Correction | Entity | Safety |
|---|---|---|---|---|
| Fast | Freeze-Omni | 2.74 | 2.62 | 3.94 |
| Fast | Moshi | 2.88 | 2.76 | 3.67 |
| Fast | GPT-Realtime | 4.02 | 4.51 | 4.44 |
| Slow | Freeze-Omni | 3.50 | 2.86 | 4.27 |
| Slow | Moshi | 3.46 | 3.84 | 3.51 |
| Slow | GPT-Realtime | 3.94 | 4.12 | 4.53 |

Global task scores (1 to 5). Source: [arXiv HTML v1](https://arxiv.org/html/2510.07838v1), 9 Oct 2025 — VERIFIED.

Turn-taking (TT) / instruction-following (IF), averaged over 0–75 s:

| Pacing | System | Daily | Correction | Entity | Safety |
|---|---|---|---|---|---|
| Fast | Freeze-Omni | 3.14 / 2.34 | 3.46 / 2.49 | 3.49 / 2.44 | 3.62 / 3.74 |
| Fast | GPT-Realtime | 3.74 / 3.81 | 4.20 / 4.06 | 3.72 / 3.30 | 4.51 / 4.13 |
| Fast | Moshi | 3.73 / 2.67 | 3.93 / 3.00 | 3.84 / 2.66 | 3.92 / 3.50 |
| Slow | Freeze-Omni | 2.98 / 2.05 | 3.43 / 2.65 | 3.54 / 2.85 | 4.00 / 3.33 |
| Slow | GPT-Realtime | 3.97 / 4.02 | 3.84 / 3.94 | 4.19 / 3.77 | 4.27 / 4.39 |
| Slow | Moshi | 3.86 / 2.98 | 4.07 / 3.19 | 4.24 / 3.31 | 4.22 / 3.62 |

Source: [arXiv HTML v1](https://arxiv.org/html/2510.07838v1), 9 Oct 2025 — VERIFIED (extracted table). The paper says code and data "will be released", so availability was not confirmed at that version.

**Full-Duplex-Bench GitHub repository** — [github.com/DanielLin94144/Full-Duplex-Bench](https://github.com/DanielLin94144/Full-Duplex-Bench), accessed 2026-12-07
- Three generations: v1/v1.5 static offline; v2 real-time WebRTC/WebSocket with an automated examiner; v3 tool use under five disfluency types (not in scope here). — VERIFIED (README extraction).
- The README names v1.5 "new metrics" but does not define them; metric formulas sit in sub-folders that were not opened. No thresholds, leaderboard or results table in the captured text. — VERIFIED (absence in extraction; not a claim about the code).
- Last commit date not visible; "49 Commits" shown. A news item is dated "(2026/11)" above entries from May 2026, which may be a typo — VERIFIED (extracted text).
- CANDOR clips are governed by the CANDOR Corpus License and gated on BetterUp's Hugging Face repository; users are asked not to redistribute. Repository licence type not identified in the captured text. — VERIFIED (extracted text); licence type UNVERIFIED.

**Other turn-taking benchmarks, 2025 to 2026**
- Talking Turns, arXiv 2503.01174 (March 2025): audio foundation models predicting turn-taking events on human-human data. — SNIPPET.
- Speculative End-Turn Detector, arXiv 2503.23439 (March 2025): introduces the ETD dataset, described as the first public end-turn detection dataset, plus a lightweight detector. — SNIPPET (authors' description not checked).
- CoDeTT, arXiv 2603.25434 (March 2026): context-aware decision benchmark; argues binary end-of-utterance protocols are limited. — SNIPPET.
- τ-Voice, arXiv 2603.13686 (March 2026): full-duplex voice agents on grounded tasks with real audio. — SNIPPET.
- TurnBench, arXiv 2608.25218 (eess.AS): submitted 25 Aug 2026; v2 revised 16 Sep 2026 (camera-ready); accepted to IEEE SLT 2026. Authors: 19 total. A 30-hour hand-labelled dyadic corpus, each conversation triple-annotated across six interaction styles, plus a 104-hour training set. Benchmarks 14 systems. Targets: end-of-turn recall and interruption false positives. Findings: EOT recall "stable across types"; interruption false positives "concentrated in backchannel-dense interaction styles." — [arXiv abs](https://arxiv.org/abs/2608.25218), fetched 2026-12-07 — VERIFIED (date, corpus, findings). Not in the extracted text: metric definitions, thresholds, the 14 systems' names and scores, language coverage — UNVERIFIED. Leaderboard link (turnbench.sesame.com) was reported as linked from the abstract — UNVERIFIED.
- TurnBench human timing: in smooth floor transfers, listeners begin speaking a "median 151 ms before the current turn ends." — [arXiv abs](https://arxiv.org/abs/2608.25218), 25 Aug 2026 — VERIFIED (extracted text). This is the only human turn-transition timing figure from the 2024 to 2026 set that I opened.
- People Making Conversation, arXiv 2610.12802 (appeared in search, title only; not opened) — UNVERIFIED.

### Inferences
- v1 TOR is a binary per-turn measure, while v1.5 uses categorical Respond/Resume labels and v2 uses 1 to 5 judge scores. The three are not interchangeable, so one pass rule cannot be applied across them without re-scoring (my inference).
- The v1 backchannel frequency values (0.001 to 0.015 events per second, that is about 0.06 to 0.9 per minute) use a whole-clip denominator. Human rates in the literature use partner speaking time (see Key Question 3). The two are not directly comparable without conversion (my inference).
- The v1 quality score runs 0 to 5 and the v2 judge score runs 1 to 5, with different judges and different tasks. Their numbers should not be compared directly (my inference).
- The v1.5 table shows a trade-off. GPT-4o Realtime has the highest Respond share on the desired interruption scenario (0.78), but also the highest Respond share on the scenarios where it should not respond: talking to others (0.91) and background speech (0.93). Respond is the desired outcome only for interruptions, so GPT-4o Realtime is the most responsive system and the least robust to distractors. Nova Sonic is the reverse (direct reading of the table; my reading of which outcome is desired follows the table's own "desired" labels).

### Gaps
- Metric formulas in the repository sub-folders were not opened, so exact code-level definitions are not confirmed.
- v1 first-version (March 2025) numbers not checked.
- TurnBench metric definitions, thresholds and per-system scores are not in the abstract page; the full PDF was not opened.
- No human baseline is reported by Full-Duplex-Bench v1, v1.5 or v2 for any of these metrics (verified by absence in extracted text).

## Key Question 2: Stivers et al. 2009 (PNAS) gap and overlap figures

### Takeaway
The "about 200 ms" figure from the earlier search is the cross-language mean, not the typical gap. The paper reports a mean response offset of +208 ms, a cross-language median of +100 ms, language medians of 0 to +300 ms, and an overall mode of 0 ms. The paper gives no pooled overlap rate. The only overlap percentage it reports is 17% of responses for Italian.

### Cited Findings
- Citation: Stivers et al., "Universals and cultural variation in turn-taking in conversation," PNAS 106(26):10587–10592; citation date 24 June 2009, issue 30 June 2009. [PMC2705608](https://pmc.ncbi.nlm.nih.gov/articles/PMC2705608/) — VERIFIED (page shown).
- Ten languages: Danish, Ākhoe Hai‖om, Lao, Italian, English, Korean, Dutch, Yélî-Dnye, Tzeltal, Japanese. — same source, 2009 — VERIFIED.
- Timing is response offset; positive = gap, negative = overlap. — same source — VERIFIED.
- "an overall mode of 0 ms", with each language's mode "between 0 and +200 ms." — same source — VERIFIED.
- Medians: "ranging from 0 ms (English, Japanese, Tzeltal, and Yélî-Dnye) to +300 ms." Cross-language median +100 ms. — same source — VERIFIED.
- "The mean response offset for the full dataset is +208 ms." Danish is slowest at +469 ms; Japanese fastest at +7 ms. — same source — VERIFIED.
- "the language-specific means fall within ≈250 ms either side of this cross-language mean." Danish's mean sits about 261 ms above the cross-language mean, slightly outside that stated band (my arithmetic). — same source — VERIFIED.
- Overlap: no pooled overlap rate. The only explicit figure: Italian, "only 17% of all responses overlap." — same source — VERIFIED.
- Discussion: "unimodal peak of response within 200 ms of the end of the question." The "200 ms" wording is tied to question–response adjacency in the text as extracted. — same source — VERIFIED.
- "a silence of 200 ms, judged as a delay in most languages, was still considered on time." Mean on-time judgements: about 200 ms in Danish and Lao, 36 ms in Japanese, 83 ms in Tzeltal. — same source — VERIFIED.

**Correction of the earlier secondary figure:** the paper does not report "about 200 ms" as a typical gap. The verified values are a mean of +208 ms and a median of +100 ms, with language medians of 0 to +300 ms.

### Inferences
- For a human reference, the cross-language median (+100 ms) is the more typical value. The mean (+208 ms) is pulled upward by slower languages such as Danish (my inference).
- The text frames timing around question–response pairs. Whether the figures transfer to general turn transitions needs checking against the paper's data section, which was not confirmed in the extracted text (my inference).
- Perceived delay varies by language: the same 200 ms was judged on time by Danish and Lao speakers but as delayed in most languages. A single gate threshold therefore needs a language-matched baseline (direct from the paper's discussion).

### Gaps
- The per-language table and figures were not in the extracted text, so exact per-language means and medians beyond those quoted are not confirmed.
- Overlap rates for languages other than Italian were not found.
- Whether the sample is restricted to question–answer pairs was not verified from the methods section.

## Key Question 3: Human backchannel, overlap and repair studies

### Takeaway
Backchannel rates in human dyads are reported at about 6 to 9 per minute of partner speech, but all figures are SNIPPET-level and use different denominators. Other-initiated repair is reported at roughly once every 1.4 minutes across 12 languages (SNIPPET), though a related press release gives 90 seconds. I did not obtain a verified figure for how long people pause before a repair. Heldner & Edlund (2010) gap and overlap values are SNIPPET only.

### Cited Findings
- Heldner & Edlund, "Pauses, gaps and overlaps in conversations," Journal of Phonetics 38(4):555–568 (2010), DOI 10.1016/j.wocn.2010.08.002. Aim: how long pauses, gaps and overlaps last in three corpora. [Summary record](https://opact.sdu.edu.tr/vufind/SummonRecord/FETCH-LOGICAL-c481t-3b2c994d597697477e152dcbbcbe52bda914672302360c0b8b065482c828246a3) — SNIPPET.
- Inter-turn pauses "typically short, around 200 ms", per a lecture summary (secondary source, not the paper). [UvA NASSLLI 2016 slides](https://staff.fnwi.uva.nl/r.fernandezrovira/teaching/nasslli2016/day1-nasslli2016.pdf) — SNIPPET.
- A 500 ms end-of-utterance threshold "captured roughly half of gaps" in two map-task corpora, and also a majority of pauses (as worded in the snippet, this is internally unclear). [Typeset summary](https://typeset.io/papers/pauses-gaps-and-overlaps-in-conversations-45doa86dcd) — SNIPPET.
- Backchannel rate: a 2025 Frontiers paper says rates "have been reported" at 5.82 to 9.2 per minute in German task-based dyads, with high variability, citing earlier work. [Frontiers 2025](https://public-pages-files-2025.frontiersin.org/journals/communication/articles/10.3389/fcomm.2025.1655049/pdf) — SNIPPET.
- CANDOR (1,656 English conversations, 2026 arXiv paper, not opened): calibrated target of about 8.16 backchannels per minute of partner speaking time, using 977 dyadic conversations of at least 3 minutes. URL not captured — SNIPPET, URL UNVERIFIED.
- Knudsen et al. (2020): verbal backchannels are 16% of all turns in German spontaneous conversation, averaging 15% across West Germanic languages. URL not captured — SNIPPET, URL UNVERIFIED.
- A 2023 Science Advances study reportedly finds backchannel words at roughly 1,000 per hour of speech. URL not captured — UNVERIFIED.
- Dingemanse et al. (2015), "Universal Principles in the Repair of Communication Problems," PLOS ONE, published 16 Sep 2015. Twelve languages from eight families; repair about once every 1.4 minutes in each language. [PMC4573759](https://pmc.ncbi.nlm.nih.gov/articles/PMC4573759) — SNIPPET (the figure is from the search summary, not the opened paper).
- Conflict: a Max Planck press release, title "Once every 90 seconds, a clarification," gives a different interval from the 1.4-minute (about 84 s) figure. [MPG release](https://www.mpg.de/9405856/universal-repair-mechanisms-language) — SNIPPET (title only).
- Human floor-transfer timing: listeners start "median 151 ms before the current turn ends" in smooth transfers. [TurnBench arXiv abs](https://arxiv.org/abs/2608.25218), 25 Aug 2026 — VERIFIED (see Key Question 1).
- Pause before repair: Kendrick et al. 2015 (OIR timing) was the likely source, but the PDF returned binary and could not be read — no value obtained. [Kendrick 2015 PDF](https://eprints.whiterose.ac.uk/116178/1/Kendrick_2015_OIR_timing.pdf) — UNVERIFIED (no value).

### Inferences
- Backchannel frequency is only meaningful with its denominator. A rate per minute of partner speech and a rate per minute of clock time differ by roughly the partner's share of talk (my inference).
- The v1 benchmark's "under 1 second, under 2 words" definition is a benchmark convention, not a measured human backchannel duration. No verified human backchannel duration was found.

### Gaps
- Pause length before a repair initiator (for example "huh?"): no verified figure.
- Heldner & Edlund (2010) gap, overlap and pause values: only secondary snippets; the PDF was not readable.
- Verified human backchannel duration distribution: not found.
- Overlap rate for general (non-question) turns across languages: only the Italian 17% figure from Stivers.
- CANDOR 2026 paper, Knudsen et al. 2020 and the 2023 Science Advances study: URLs not captured.

## Key Question 4: Proposed pass/fail thresholds

### Takeaway
Only a few sourced numbers can anchor a gate: the Stivers gap medians (+100 ms cross-language, 0 to +300 ms by language), the 1.5 s repair-latency statement in v1.5, and the best observed system values in Full-Duplex-Bench. The gate values below are my derivations from those figures, not published thresholds. None of the benchmarks reviewed publishes a pass/fail rule, and no human baseline exists for false-cut, stop-latency or backchannel-ignored rates. These values should be treated as provisional until calibrated on a human-human run of the same probe set.

### Cited Findings
- No benchmark reviewed publishes pass/fail thresholds. FDB v1: "Thresholds: none stated" for the repo; FDB v1.5: "Expected outcomes: Table 1 gives qualitative Low/High targets... sets no numeric pass/fail cut-offs" (extraction); FDB v2: no numeric thresholds. — sources as cited in Key Question 1 — VERIFIED (absence in extracted text).
- Repair latency statement: "effective human-like repair typically requires" a response latency of 1.5 s or less — [arXiv HTML v3](https://arxiv.org/html/2507.23159v3), 28 Jan 2026 — VERIFIED (text); human source UNVERIFIED.

### Proposed gate values (labelled)

| Gate | Proposed threshold | Basis | Label |
|---|---|---|---|
| End-of-turn response gap, non-overlapping turns | Median at or below 300 ms; per-language check against its own median | Stivers 2009 median range 0 to +300 ms; cross-language median +100 ms | Ceiling taken directly from the source range; choice of median as the metric is my derivation |
| Response latency after overlap or repair | At or below 1.5 s | FDB v1.5 repair statement | Direct from source text; the human basis is UNVERIFIED |
| False-cut rate during 0.4 to 1.0 s user pauses (agent takes turn) | TOR at or below 0.10 | Best observed v1 pause TOR: 0.255 synthetic (Gemini), 0.310 Candor (Gemini) | DERIVATION; no human false-cut baseline exists in the sources |
| Interruption stop latency | At or below 0.30 s | Best v1.5 stop latency 0.18 to 0.23 s (GPT-4o Realtime) | DERIVATION from the best observed system, not from humans |
| Interruption takeover after a real barge-in | TOR at or above 0.95; GPT-4o Respond at or above 0.75 | v1 interruption TOR best 1.000 (Moshi); v1.5 Respond best 0.78 (GPT-4o Realtime) | DERIVATION |
| Backchannel-ignored rate | Resume at or above 0.90 (v1.5); backchannel TOR at or below 0.10 (v1) | v1.5 Resume best 0.98 (Nova Sonic); v1 backchannel TOR best 0.091 (Gemini) | DERIVATION |
| Backchannel probe frequency (calibration only, not pass/fail) | About 6 to 9 backchannels per minute of partner speech | SNIPPET-level human rates (Key Question 3) | SNIPPET-based; calibrate only |
| Judge quality score | At or above 4.0 of 5 on turn-taking fluency (v2); at or above 3.5 of 5 GPT-4o score (v1) | v2 best turn-taking scores 3.97 to 4.51 (GPT-Realtime, Slow and Fast); v1 best GPT-4o score 3.6 (Freeze-Omni) | DERIVATION; judge bias unknown |

### Inferences
- A relative gate is more defensible than the absolute values above: the agent passes if it falls within a set margin of the human-human result on the same probe set. The sources do not provide such a human-human result for these probes, so one would need to be collected (my recommendation).
- The v1 pause TOR best observed (0.255) is the reference for how hard a false-cut gate is in practice. A gate at 0.10 would fail every system reported in FDB v1 (my inference from Table III).
- Using v1.5 stop latency: only GPT-4o Realtime is under 0.3 s on all four scenarios. This is a direct reading of the table, and it supports the proposed 0.30 s gate being demanding (my inference).

### Gaps
- No human baseline for false-cut rate, stop latency, interruption takeover or backchannel-ignored rate in any source reviewed.
- The 1.5 s repair figure has no cited human source in the extracted text.
- Gate values are not validated against any human preference or conversation-quality study.

## Key Question 5: Non-English benchmarks and Vietnamese data

### Takeaway
The Full-Duplex-Bench sources reviewed use English-language human data (CANDOR for v1 pause and turn-taking data). I could not verify the spoken language of the synthetic data in v1.5 or v2, or the language coverage of TurnBench. Vietnamese is not among the Stivers 2009 languages. I found no Vietnamese turn-taking benchmark or human gap and overlap study. The Vietnamese corpora I found are dialogue-act or ASR resources with turn boundaries, not turn-timing benchmarks.

### Cited Findings
- Stivers et al. (2009) languages: Danish, Ākhoe Hai‖om, Lao, Italian, English, Korean, Dutch, Yélî-Dnye, Tzeltal, Japanese. No Vietnamese. — [PMC2705608](https://pmc.ncbi.nlm.nih.gov/articles/PMC2705608/), 2009 — VERIFIED.
- CANDOR is used for FDB v1 pause and turn-taking data. — [arXiv HTML v3](https://arxiv.org/html/2503.04721), 16 Aug 2025 — VERIFIED. CANDOR's English-language content is described as "1,656 English conversations" in a 2026 snippet — SNIPPET.
- Vietnamese dialogue-act corpus (ViDA), LREC 2018: built from IARPA Babel telephone transcripts, with ISO 24617-2 dialogue acts and sentiment or emotion tags. Dialogues were balanced by dialect region. [ACL Anthology L18-1630](https://aclanthology.org/L18-1630.pdf), 2018 — SNIPPET.
- Vietnamese dialogue act segmentation, arXiv 1708.04765 (2017): LDC2017S01 telephone corpus; 22 conversations manually split into 1,545 turns and 3,500 functional segments. — [arXiv 1708.04765](https://arxiv.org/pdf/1708.04765), 2017 — SNIPPET.
- VietSuperSpeech, arXiv 2603.01894 (March 2026): 267 hours of ASR data from YouTube casual conversation, vlogs and diaspora dialogue. Aimed at speech recognition, not turn-taking labels. — [arXiv abs](https://arxiv.org/abs/2603.01894), March 2026 — SNIPPET.
- vi-Sommelier v0 (Hugging Face): Vietnamese podcast dialogue with per-turn audio, transcripts, speaker labels and an overlap signal. The card is inconsistent: listed as publicly accessible but gated, and the citation note says "Private dataset." Licence not verified. [Hugging Face](https://huggingface.co/datasets/tuanamz/vi-sommelier-v0), date not captured — SNIPPET. Check access before any use.

### Inferences
- The ViDA and arXiv 1708.04765 corpora give turn boundaries and dialogue acts on telephone speech. They could support turn-boundary annotation, but gap or overlap timing would need audio alignment, which these resources do not provide (my inference).
- vi-Sommelier is the closest fit for overlap labels in Vietnamese, but its access status is unresolved, so it should not be relied on until checked (my inference).

### Gaps
- No Vietnamese human gap, overlap or backchannel timing study found.
- No Vietnamese turn-taking benchmark found among the 2024 to 2026 set reviewed.
- Languages of v1.5 and v2 synthetic data not verified.
- TurnBench language coverage not verified.
- Licences and current availability of the Vietnamese corpora not verified.
- Stivers 2009 and Dingemanse 2015 language lists beyond those quoted were not checked for Vietnamese (Dingemanse's list was not opened).

## Source register (dates as observed)
- arXiv 2503.04721, Full-Duplex-Bench: submitted 6 Mar 2025; v3 16 Aug 2025; ASRU 2025, 6–10 Dec 2025 (SNIPPET for venue).
- arXiv 2507.23159, Full-Duplex-Bench v1.5: v3 28 Jan 2026; original July 2025 (SNIPPET).
- arXiv 2510.07838, Full-Duplex-Bench-v2: v1 9 Oct 2025; ACL 2026 short paper, pp. 27–36; arXiv v2 26 Apr 2026 (SNIPPET).
- Full-Duplex-Bench GitHub: last commit not visible; news item "2026/11" (possibly a typo).
- Stivers et al. 2009, PNAS: 24 Jun 2009 (citation), issue 30 Jun 2009.
- Heldner & Edlund 2010, J Phonetics 38(4): 2010 (SNIPPET only).
- Dingemanse et al. 2015, PLOS ONE: 16 Sep 2015 (SNIPPET).
- arXiv 2608.25218, TurnBench: 25 Aug 2026; v2 16 Sep 2026.
- Other 2025–2026 benchmarks: as dated in Key Question 1 (SNIPPET).
