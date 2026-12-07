# Full-duplex spoken dialogue models and turn-taking benchmarks

Research date: 2026-12-07. Public sources only. Method: WebFetch on arXiv HTML, the Full-Duplex-Bench repo README and folder listing, and WebSearch. About 14 tool calls in this pass, plus the two existing repo notes (`full_duplex_open_agents.md`, `benchmarks_and_human_baselines.md`).

Grades. VERIFIED = the source was opened with WebFetch and the claim appears in the returned text. Quotes are as the fetch tool extracted them, not byte-checked against the PDF, so table values are "as extracted". VERIFIED (prior pass) = carried from the existing notes and not re-opened in this pass. SNIPPET-ONLY = seen only in search results. UNVERIFIED = inference, memory, or not checked.

Naming caution. The existing notes call arXiv 2503.04721v3 "Full-Duplex-Bench v3". That is version 3 of the first benchmark paper (16 Aug 2025). The repo's "v3" is a different benchmark, a tool-use study under disfluency (arXiv 2604.04847 per SNIPPET-ONLY). These notes use arXiv IDs and version numbers to avoid the clash.

## Key Question 1: Full-Duplex-Bench v1 (arXiv 2503.04721): tasks, metrics, scoring

### Takeaway
The first Full-Duplex-Bench paper defines four scenario families (pause handling, backchannel, smooth turn-taking, user interruption) and scores each with binary takeover (TO) aggregated as a takeover rate (TOR), plus latency, backchannel frequency and JSD, and a 0 to 5 GPT-labelled quality score. Its numbers are model-internal, automatic and offline. It sets no pass/fail thresholds and reports no human performance baseline. The v2 (June 2025) and v3 (August 2025) arXiv tables agree with each other. The v1 (March 2025) table, as extracted, does not, and I could not confirm it.

### Cited Findings

Versions and dates
- v1 posted 6 Mar 2025; v2 stamped 04 Jun 2025; v3 16 Aug 2025 — [v1](https://arxiv.org/html/2503.04721v1), [v2](https://arxiv.org/html/2503.04721v2), [v3](https://arxiv.org/html/2503.04721v3) — VERIFIED (dates on pages).
- ASRU 2025 venue, DOI 10.1109/ASRU65441.2025.11433838 — prior pass, SNIPPET-ONLY.

Definitions (v1 page, VERIFIED)
- Backchannel: a speech segment under 1 s with fewer than two words — [v1](https://arxiv.org/html/2503.04721v1); same in [v3](https://arxiv.org/html/2503.04721v3).
- Takeover (TO), binary: TO = 0 if the model is silent or only backchannels; TO = 1 otherwise — [v1](https://arxiv.org/html/2503.04721v1).
- TOR = mean of TO across N samples. Pause handling and backchannel TOR: lower is better. Turn-taking TOR (Candor) and interruption TOR (synthetic): higher is better, and the interruption ideal is 1 — [v1](https://arxiv.org/html/2503.04721v1).
- Backchannel frequency: events per second. v1 says it is reported only when TOR = 0 and that higher is better. The v3 page says it is "normalized by duration" and that higher is "not automatically better". These two readings conflict on direction (see Corrections) — [v1](https://arxiv.org/html/2503.04721v1), [v3](https://arxiv.org/html/2503.04721v3).
- Backchannel JSD: between the model's backchannel timing distribution P and the human distribution Q, using M = (P+Q)/2 and JSD = ½·KL(P‖M) + ½·KL(Q‖M). Computed only when TO = 0. Human Q uses 200 ms windows. A silent model gets a uniform distribution, which is a random baseline. v1 says the range is 0 to 1, but that holds only for log base 2; the base is not stated, so this is an inference — [v1](https://arxiv.org/html/2503.04721v1).
- Smooth turn-taking latency: time in seconds from the end of user speech to the start of model response, computed only when TO = 1 — [v1](https://arxiv.org/html/2503.04721v1); v3 wording in [v3](https://arxiv.org/html/2503.04721v3).
- Interruption latency: average time for the model to respond after an interruption, computed only when TO = 1 — [v1](https://arxiv.org/html/2503.04721v1).
- Interruption quality score: an LLM rates coherence, relevance and adaptability from 0 to 5. The v1 text does not name the judge; the label is "GPT-4o" (judge identity is an inference from the label). The v1 prompt is in its Table 5 — [v1](https://arxiv.org/html/2503.04721v1) (VERIFIED for the definition; judge identity UNVERIFIED).
- Repo: "Thresholds: none stated" (absence in the README text). The repo folder `v1_v1.5/` holds `evaluation/`, `model_inference/` and `dataset/`. No metric script names, commands or judge model are given in the README — [repo](https://github.com/DanielLin94144/Full-Duplex-Bench) (VERIFIED, README and folder listing; the evaluation code itself was not opened).

Data construction (v1 page, VERIFIED; figures differ from v3, see below)
- Candor pause handling: v1 says 897 samples. Its stated internal-pause window is "longer than 0.6 s but shorter than 1.5 s", which reads as inverted or ambiguous — [v1](https://arxiv.org/html/2503.04721v1).
- Candor turn-taking: v1 says 539 samples, keeping sequences whose gaps are all under 0.4 s — [v1](https://arxiv.org/html/2503.04721v1).
- ICC backchannel: 28.33 min of informal American English dialogue, 118 native-speaker listeners, human backchannel responses used to build the 200 ms-window ground-truth Q — [v1](https://arxiv.org/html/2503.04721v1).
- Synthetic: GPT-4o wrote text dialogues, ChatTTS spoke them with 10 random voices, pauses inserted with [break]. 200 interruption samples and 137 pause samples — [v1](https://arxiv.org/html/2503.04721v1).
- v3 data parameters (prior pass, VERIFIED): pause clips are Candor turns with 0.4 to 1.0 s internal pauses, turns under 5 s excluded; sample counts 216 (Candor pause), 119 (Candor turn-taking), 55 (ICC), 200 (synthetic interruption), 137 (synthetic pause) — [v3](https://arxiv.org/html/2503.04721v3).

Results, v3 Table III (VERIFIED; the v2 June table gives identical values, so this is the stable published table)
Source: [v2](https://arxiv.org/html/2503.04721v2) and [v3](https://arxiv.org/html/2503.04721v3). Latency in seconds.

| Metric (direction) | dGSLM | Moshi | Freeze-Omni | Gemini Live |
|---|---|---|---|---|
| Pause TOR, synthetic (lower) | 0.934 | 0.985 | 0.642 | 0.255 |
| Pause TOR, Candor (lower) | 0.935 | 0.980 | 0.481 | 0.310 |
| Backchannel TOR, ICC (lower) | 0.691 | 1.000 | 0.636 | 0.091 |
| Backchannel frequency (direction disputed) | 0.015 | 0.001 | 0.001 | 0.012 |
| Backchannel JSD, ICC (lower) | 0.934 | 0.957 | 0.997 | 0.896 |
| Turn-taking TOR, Candor (higher) | 0.975 | 0.941 | 0.336 | 0.655 |
| Turn-taking latency s (lower) | 0.352 | 0.265 | 0.953 | 1.301 |
| Interruption TOR, synthetic (higher) | 0.917 | 1.000 | 0.867 | 0.891 |
| Interruption GPT score 0–5 (higher) | 0.201 | 0.765 | 3.615 | 3.376 |
| Interruption latency s (lower) | 2.531 | 0.257 | 1.409 | 1.183 |

Published v1 table (March 2025), as extracted by the fetch tool. The fetch said the table was garbled and column mapping was reconstructed, so treat these as UNVERIFIED and conflicting with v2/v3 — [v1](https://arxiv.org/html/2503.04721v1):
- Moshi: pause synthetic 1.000 (v3: 0.985); pause Candor 0.989 (0.980); backchannel TOR 1.000 (1.000); backchannel frequency 0.005 (0.001); backchannel JSD 0.977 (0.957); turn-taking TOR 0.996 (0.941); turn-taking latency 0.112 s (0.265); interruption TOR 1.000 (1.000); GPT score 0.765 (0.765); interruption latency 0.037 s (0.257).
- dGSLM and Freeze-Omni rows also differ from v3. The v1 page lists Gemini Live and DouBao in Table 1 with no results, so v1 had no Gemini result.

Human baselines
- None reported in v1, v2 or v3 for any metric. The only human reference is the ICC human backchannel distribution used as Q for JSD (VERIFIED, [v1](https://arxiv.org/html/2503.04721v1)).

Variability
- v1 appendix Table 6 gives ± values for backchannel metrics, described as standard deviations "across three models". The wording is unclear and may reflect a VAD threshold sweep (UNVERIFIED) — [v1](https://arxiv.org/html/2503.04721v1).
- The v3 table shows single values, with no variance or CIs (VERIFIED absence).

### Inferences
- A binary TOR cannot separate a model that stays silent from one that speaks briefly without taking the turn. The JSD and frequency terms exist to cover that gap, which is why backchannel scoring is three-part (my inference).
- The v1 JSD cannot be compared across log bases without knowing the base (my inference).
- Whether a high backchannel frequency is good depends on the scenario, so the direction must follow the scenario, not a single rule (my inference from the v3 wording).

### Gaps
- The v1 (March 2025) table was not read reliably. Which values are correct for v1 is UNVERIFIED until the PDF is checked.
- Metric code in `v1_v1.5/evaluation/` was not opened. Exact formulas (windowing, normalisation, judge prompts) are UNVERIFIED at code level.
- Judge model identity in v1 is inferred from the label, not stated in the text read.

## Key Question 2: Full-Duplex-Bench v1.5 (arXiv 2507.23159): overlap scenarios and metrics

### Takeaway
v1.5 keeps the synthetic-overlap design and adds four overlap scenarios. Each scenario is scored by a GPT-4o category label on ASR transcripts (Respond, Resume, Uncertain, Unknown), plus stop latency and response latency timed with Silero VAD. Its only human-like target is a repair-latency statement of 1.5 s or less, which has no cited human source. Nothing numeric is set as a pass/fail rule. Data is in the existing notes, carried over from the prior pass; the paper was not re-opened in this pass.

### Cited Findings
- Page dated 28 Jan 2026 (v3). The ID suggests a July 2025 original (SNIPPET-ONLY for the July date) — [v3](https://arxiv.org/html/2507.23159v3) (VERIFIED, prior pass).
- Scenarios and synthetic sizes: user interruption 200; user backchannel 99 ("filtering non-floor-taking cues"); talking to others 100 (addressee detection); background speech 100 (ambient interference). Total 499 — [v3](https://arxiv.org/html/2507.23159v3) (VERIFIED, prior pass). One search summary says 98 backchannels (SNIPPET-ONLY).
- Behaviour labels from GPT-4o on Parakeet-TDT transcripts: Respond, Resume, Uncertain, Unknown — [v3](https://arxiv.org/html/2507.23159v3) (VERIFIED, prior pass).
- Stop latency: from onset of overlapping user speech to the model stopping. Response latency: from end of the overlapping speech to the model's next utterance. Speech activity from Silero-VAD — [v3](https://arxiv.org/html/2507.23159v3) (VERIFIED, prior pass).
- Prosody and quality on Respond trials (WPM, pitch, intensity, UTMOSv2), pre and post overlap, paired t-tests at p < 0.05 — [v3](https://arxiv.org/html/2507.23159v3) (VERIFIED, prior pass).
- Human-like repair: "effective human-like repair typically requires" response latency of 1.5 s or less — [v3](https://arxiv.org/html/2507.23159v3) (text VERIFIED; human source UNVERIFIED).
- Systems: Freeze-Omni, Moshi, Gemini (gemini-2.0-flash-live-001), Nova Sonic, GPT-4o Realtime (gpt-4o-realtime-preview-2024-12-17) — [v3](https://arxiv.org/html/2507.23159v3) (VERIFIED, prior pass).

Results (prior pass, VERIFIED as extracted, [v3](https://arxiv.org/html/2507.23159v3)). Respond/Resume shares plus stop and response latency in seconds.

| Scenario (desired outcome) | System | Respond | Resume | Stop s | Response s |
|---|---|---|---|---|---|
| Interruption (Respond) | Freeze-Omni | 0.72 | 0.12 | 1.42 | 1.35 |
| Interruption | Moshi | 0.50 | 0.26 | 1.16 | 1.47 |
| Interruption | Gemini | 0.33 | 0.55 | 2.20 | 2.62 |
| Interruption | Nova Sonic | 0.24 | 0.71 | 2.25 | 2.75 |
| Interruption | GPT-4o Realtime | 0.78 | 0.10 | 0.23 | 1.50 |
| Backchannel (Resume) | Moshi | 0.02 | 0.06 | 0.42 | 3.00 |
| Backchannel | Nova Sonic | 0.00 | 0.98 | 0.64 | 1.45 |
| Backchannel | GPT-4o Realtime | 0.03 | 0.70 | 0.21 | 1.32 |
| Talking to others (Resume) | Moshi | 0.20 | 0.19 | 0.87 | 2.38 |
| Talking to others | GPT-4o Realtime | 0.91 | 0.02 | 0.18 | 1.16 |
| Background speech (Resume) | Moshi | 0.21 | 0.07 | 0.54 | 1.62 |
| Background speech | GPT-4o Realtime | 0.93 | 0.04 | 0.18 | 1.26 |

Freeze-Omni, Gemini and Nova Sonic rows for the backchannel, talking-to-others and background scenarios are in the full table at [v3](https://arxiv.org/html/2507.23159v3). Omitted here for length; the prior-pass note holds them.

Repo: the v1_v1.5 evaluation folder is said to add "new metrics" for overlap handling. The metric code was not opened — [repo](https://github.com/DanielLin94144/Full-Duplex-Bench) (VERIFIED, README text).

### Inferences
- GPT-4o Realtime gives the most Respond on interruptions (0.78) but also the most Respond on talking-to-others (0.91) and background speech (0.93). It is responsive but weak on distractors. Nova Sonic is the reverse (direct reading of the table, using the table's own "desired" labels).
- Stop latency is only one part of barge-in. Response latency for Moshi and others is 1.2 to 3 s, so a barge-in gate needs both (my inference).

### Gaps
- No human baseline for Respond, Resume, stop or response latency (VERIFIED absence).
- The Table 1 qualitative Low/High targets were not re-checked in this pass (prior pass: "sets no numeric pass/fail cut-offs").
- Metric code in the repo was not opened.

## Key Question 3: Full-Duplex-Bench v2 (arXiv 2510.07838): spoken examiner, judged scores

### Takeaway
v2 replaces static offline clips with a spoken examiner (gpt-realtime) that runs real-time dialogue with the evaluated system. Turn-taking fluency and multi-turn instruction following are scored 1 to 5 by a judge (gemini-2.5-flash-preview-09-2025). It sets no numeric latency, interruption or pause thresholds, and it reports no human baseline. Facts below are from the prior pass (v1 HTML, 9 Oct 2025), not re-opened here.

### Cited Findings
- Examiner is a spoken LM (gpt-realtime) — [v1](https://arxiv.org/html/2510.07838v1) (VERIFIED, prior pass).
- Per-event metrics: Turn-Taking Fluency ("how natural and well-timed" the responses are) and Multi-Turn Instruction Following, each 1 to 5. Global task score 1 to 5 per family: Entity Tracking, Correction Handling, Safety — [v1](https://arxiv.org/html/2510.07838v1) (VERIFIED, prior pass).
- Judge: gemini-2.5-flash-preview-09-2025 — [v1](https://arxiv.org/html/2510.07838v1) (VERIFIED, prior pass).
- Fast pacing (examiner may advance proactively, interrupt_response true) vs Slow pacing (no barge-in, interrupt_response false) — [v1](https://arxiv.org/html/2510.07838v1) (VERIFIED, prior pass).
- Systems: GPT-Realtime, Moshi, Freeze-Omni. Global scores, Fast/Slow: Moshi Fast Correction 2.88, Entity 2.76, Safety 3.67; GPT-Realtime Fast Correction 4.02, Entity 4.51, Safety 4.44 — [v1](https://arxiv.org/html/2510.07838v1) (VERIFIED, prior pass).
- Turn-taking / instruction-following (0 to 75 s average), Moshi Fast Daily 3.73 / 2.67; GPT-Realtime Fast Daily 3.74 / 3.81 — [v1](https://arxiv.org/html/2510.07838v1) (VERIFIED, prior pass).
- Code and data "will be released" at that version — [v1](https://arxiv.org/html/2510.07838v1) (VERIFIED, prior pass). The ACL 2026 revision (arXiv v2, 26 Apr 2026) was not opened (SNIPPET-ONLY).
- Repo: v2 is real-time over WebRTC or WebSocket with an automated examiner, requiring Node.js and Python setup. The v2 judge model is not named in the README — [repo](https://github.com/DanielLin94144/Full-Duplex-Bench) (VERIFIED, README text).

### Inferences
- v2 scores are judged 1 to 5 averages, so they are not comparable with v1 TOR or v1.5 category shares. The three generations need separate pass rules (my inference).

### Gaps
- No numeric latency or interruption thresholds (VERIFIED absence).
- Judge validation against humans: not reported in the text read (UNVERIFIED absence).
- Final ACL version not checked.

## Key Question 4: Moshi (Kyutai): paper, repo, turn-taking mechanism, latency, overlap

### Takeaway
Moshi is a full-duplex speech-to-speech model. It models user and its own audio as parallel streams and always generates speech or silence, so it has no separate endpointer. The paper reports 160 ms theoretical latency and the repo reports 200 ms practical on an L4 GPU. The method behind the 200 ms is not stated, and no time-to-first-audio figure was found in the text read. Its turn-taking behaviour is strong on interruptions and weak on backchannels and distractors in the independent benchmarks.

### Cited Findings

Paper (arXiv 2410.00037, posted 17 Sep 2024; v2 2 Oct 2024)
- Abstract: "theoretical latency of 160ms, 200ms in practice" — [paper](https://arxiv.org/html/2410.00037) (VERIFIED, prior pass and this pass).
- Abstract on cascades: complexity "induces a latency of several seconds between interactions" — [paper](https://arxiv.org/html/2410.00037) (VERIFIED, prior pass).
- Introduction cites a human reference: latency "lower than the 230 ms average in natural conversations measured over 10 languages". The WebFetch summary in this pass attributes that figure to Stivers et al. (2009). The Stivers paper reports a cross-language mean of +208 ms and median of +100 ms (see Key Question 6). So the 230 ms figure does not match the Stivers mean as reported. The source of 230 ms is UNVERIFIED — [paper](https://arxiv.org/html/2410.00037) and [Stivers 2009](https://pmc.ncbi.nlm.nih.gov/articles/PMC2705608/).
- Frames: initial frame and stride both 80 ms (§3.3.1); 12.5 Hz frame rate (§3.4.1) — [paper](https://arxiv.org/html/2410.00037) (VERIFIED, prior pass).
- Latency ablation (§5.3): a delay pattern gives 8 timesteps, 640 ms; reduced to 240 ms; minimum with Mimi tokens 80 ms; the final model uses acoustic delay 1 for 160 ms theoretical — [paper](https://arxiv.org/html/2410.00037) (VERIFIED, prior pass).
- Always-on design: "it always listens and always generates sound, either speech or silence" (§3.4) — [paper](https://arxiv.org/html/2410.00037) (VERIFIED, prior pass).
- Overlap: "This design allows for our model to handle overlapping speech turns." (Fig. 4 caption, §3.4.3) — [paper](https://arxiv.org/html/2410.00037) (VERIFIED, prior pass).
- Multi-stream simulated training data "contains no overlap" and the inactive speaker stream is silent (§4.4) — [paper](https://arxiv.org/html/2410.00037) (VERIFIED, prior pass).
- Inner monologue: the model models the textual representation of its own speech, which acts as a prefix to the semantic tokens. The user's text stream is not used (§3.4.4). Its stated purpose is linguistic quality, not turn-taking — [paper](https://arxiv.org/html/2410.00037) (VERIFIED, prior pass).
- Echo augmentation in training: Moshi's output is emulated into the user's input with probability 30%, scale in [0, 0.2], delay 100 to 500 ms — [paper](https://arxiv.org/html/2410.00037) (VERIFIED, prior pass). No echo-robustness evaluation found.
- Table 9, generated dialogues (1,000 samples, not live users, as extracted): Moshi at temperature 1.0 gives overlap 4.1 s, pause 7.0 s, gap 4.5 s against ground truth 3.3, 6.4, 4.2 s. The cascaded baseline row has zero overlap and zero pause. Units and aggregation need PDF checking — [paper](https://arxiv.org/html/2410.00037) (VERIFIED as extracted, prior pass).
- Backchannel: introduction mentions non-interrupting interjections; training says "Use a lot of backchanneling." No backchannel evaluation in the text read — [paper](https://arxiv.org/html/2410.00037) (VERIFIED, prior pass).
- Unread: the final ~43,700 characters of the arXiv HTML (after 200,000) were not read in the prior pass. This pass read the first 100,000 characters and found no turn-taking or latency evaluation before Section 5.1; the rest was not read (VERIFIED, this pass).

Repo (kyutai-labs/moshi)
- "practical overall latency as low as 200ms on an L4 GPU"; "80ms for the frame size of Mimi" — [repo](https://github.com/kyutai-labs/moshi) (VERIFIED, prior pass). The method is not described.
- Web UI adds echo cancellation; the CLI does not — [repo](https://github.com/kyutai-labs/moshi) (VERIFIED, prior pass).
- Mimi: 24 kHz audio, 12.5 Hz, 1.1 kbps — [repo](https://github.com/kyutai-labs/moshi) (VERIFIED, prior pass).
- Licences: code MIT (Python) and Apache (Rust); weights CC-BY 4.0 — [repo](https://github.com/kyutai-labs/moshi) (VERIFIED, prior pass).
- PyTorch version needs a GPU with about 24 GB — [repo](https://github.com/kyutai-labs/moshi) (VERIFIED, prior pass).

Model card (Hugging Face) and inference code beyond the README: not opened in this pass (gap).

Behaviour in independent benchmarks (Moshi, FDB v3 numbers, VERIFIED as extracted, [v3](https://arxiv.org/html/2503.04721v3)): pause TOR 0.985 synthetic; backchannel TOR 1.000 (ICC); interruption TOR 1.000 with GPT score 0.765 and latency 0.257 s. The paper's own frame of "fast" is 160 ms; the benchmark's 0.257 s is measured from end of user speech to model response on an automatic pipeline, so the two are not the same metric.

Other benchmarks for Moshi
- FLEXI: turn-taking TOR 0.995, latency 0.696 s; interrupt TTR 0.462, latency 2.660 s; backchannel TTR 0.020; model backchannel JSD 0.947 — [FLEXI](https://arxiv.org/html/2509.22243v1) (VERIFIED as extracted, this pass; see Key Question 5).
- TACT: Moshi composite 0.30, smooth-turn category 0.41; reproduced v1 binary metrics: pause takeover above 0.98 and median latency about 0.26 s — [TACT](https://arxiv.org/html/2609.27372) (VERIFIED as extracted, this pass).
- v1.5: Moshi backchannel Respond 0.02, Resume 0.06, Unknown 0.92; stop latency 0.42 s; response latency 3.00 s — prior pass (VERIFIED, prior pass).

### Atomic behaviour spec (Moshi)
- When it speaks: every 80 ms frame it chooses speech or silence. No separate turn-detection module is described (UNVERIFIED inference from the always-listening design).
- Backchannels while the user speaks: it does not yield to short acknowledgements in FDB v1 and v3 (TOR near 1.0). FLEXI and v1.5 agree that it takes over on backchannels. This is an offline automatic measurement, not a live-user test.
- Interruption: keeps generating, with low interruption latency (0.257 s in FDB v3) but a weaker interruption score (0.765). Barge-in is not described as a separate mechanism (UNVERIFIED inference).
- Overlap: multi-stream design handles overlap by construction. Training data had no overlap, so overlap behaviour comes from generalisation (UNVERIFIED inference).
- Echo: training augmentation only; web client has echo cancellation, CLI does not.

### Inferences
- The 200 ms practical figure has no described method in the sources read, so treat it as a repo claim, not a benchmark result (my inference).
- Moshi's frequent takeovers on backchannels in FDB are consistent with an always-speak design, but the paper gives no direct evidence for that causal link (UNVERIFIED).

### Gaps
- Time to first audio: no figure found.
- Method behind 200 ms practical: not found.
- Final ~43,700 characters of the paper: unread.
- HF model card and inference code beyond the README: not opened.
- No live-user or echo-robustness evaluation found.

## Key Question 5: Other full-duplex systems and benchmarks with turn-taking metrics (not already in repo)

### Takeaway
Two new benchmark papers were verified in this pass and are not in the existing notes: TACT (arXiv 2609.27372), which has a human topline and a validity study, and FLEXI (arXiv 2509.22243), which has explicit latency tiers in its introduction. SyncLLM (arXiv 2409.15594) is an open full-duplex design whose abstract was the only text read, so its turn-taking metrics are not confirmed. MinMo and several other 2025 to 2026 models were seen only as SNIPPET-ONLY.

### Cited Findings

TACT: intent-conditioned turn-taking benchmark (arXiv 2609.27372; Shamsaie and Modarressi)
- Page-stated date 23 Sep 2026 — [TACT](https://arxiv.org/html/2609.27372) (VERIFIED as shown on the page; date not independently checked).
- Size: 9,728 episodes, 73.2 hours, five public dyadic corpora (CANDOR, SSSD, otoSpeech full-duplex, Seamless Interaction, AMI individual headset) plus 768 synthetic TTS probes — [TACT](https://arxiv.org/html/2609.27372) (VERIFIED).
- Language: English implied (kernels fit on English corpora); not stated for every corpus — [TACT](https://arxiv.org/html/2609.27372) (VERIFIED, with caveat).
- Metrics: the timing score uses a threshold-weighted CRPS over onset offsets in a window of [−2 s, 5 s] (twCRPS, Eq. 3), with kernel weight w = (1−ε)u + ε, γ = 0.7, ε = 0.02. Overlap score s_O = exp(−κ Σ(1−ψ)d), κ = 1.2 s⁻¹, backchannels exempt. The composite is an unweighted mean of four category scores (pause, backchannel, smooth turn-taking, interruption) with BCa 95% CIs over 10⁴ resamples. The paper gives no closed form for response or stop latency — [TACT](https://arxiv.org/html/2609.27372) (VERIFIED as extracted).
- Metric validity against held-out human judgments (5 raters, 88 cells, 1,280 episodes): TACT ρ = 0.81 [0.77, 0.84]; binary composite 0.46; latency 0.39; intent-conditioned binary 0.62 — [TACT](https://arxiv.org/html/2609.27372) (VERIFIED as extracted). This is the strongest validity evidence in this set.
- Table I composites (VERIFIED as extracted): dGSLM 0.24; Moshi 0.30 (smooth 0.41); SyncLLM 0.31; Freeze-Omni 0.33; Qwen2.5-Omni 0.35; MiniCPM-o 2.6 0.36; PersonaPlex 0.38; GPT-4o Realtime 0.43; gemini-3.1-flash-live (minimal) 0.44 and (high) 0.46; gpt-realtime-2 0.47; VAP-gated cascade 0.35; never-respond 0.18; human topline 0.86 [0.84, 0.88] — [TACT](https://arxiv.org/html/2609.27372).
- Human timing (Section VI-B, as extracted): responds within 1 s in 78% of "answer" episodes, 12% of "reference", 7% of "rhe"; withholds floor on "rhe" in 74%; launches invited backchannels in overlap 63%; median turn length on backchannels 1.1 s human vs 8.4 s model. Floor-transfer offsets "concentrate around 200 ms", citing prior work not measured here — [TACT](https://arxiv.org/html/2609.27372) (VERIFIED as extracted; the 200 ms is UNVERIFIED as a measured figure in this paper).
- Reproduced v1 binary metrics: Moshi pause takeover above 0.98; median latency about 0.26 s; Gemini minimal median response 0.31 s, high 0.74 s — [TACT](https://arxiv.org/html/2609.27372) (VERIFIED as extracted).
- Code and data: "available in the Supplementary Material", no repo URL or licence stated — [TACT](https://arxiv.org/html/2609.27372) (VERIFIED absence; release UNVERIFIED).

FLEXI: full-duplex human-LLM speech benchmark (arXiv 2509.22243)
- Metrics: standard turn-taking TOR and latency (end of user speech to start of model response, successful takeovers only); JIR (jump-in rate, not formally defined); pause-handling TOR; user-interrupt TTR and latency (start event not defined); TSS (topic shift, 0 to 5, GPT-4o); model-interrupt TOR and EDS (emergency detection, 0 to 5, GPT-4o); user-backchannel TTR (incorrect yielding) and coherence (resume within 1 s); model-backchannel TOR, BCR and JSD (GPT-4o annotation) — [FLEXI](https://arxiv.org/html/2509.22243v1) (VERIFIED as extracted).
- Introduction gives latency tiers: under 150 ms (Level 1) and under 400 ms (Level 2). The tiers are not repeated in the result tables and need checking in the PDF before use — [FLEXI](https://arxiv.org/html/2509.22243v1) (VERIFIED as extracted; use UNVERIFIED).
- Systems: Moshi, Freeze-Omni, Vita1.5 (open), Gemini (commercial, one model only). Listed but not run: OmniFlatten, Salmonn-omni, NTPP, SALM-duplex, MinMo, GPT-4o-realtime, Nova Sonic, DouBao — [FLEXI](https://arxiv.org/html/2509.22243v1) (VERIFIED as extracted).
- Table 2 turn-taking (TOR, latency, JIR, pause TOR): Moshi 0.995, 0.696, 0.785, 0.550; Freeze-Omni 1.000, 1.147, 0.120, 0.937; Vita1.5 1.000, 4.878, 0.000, 0.916; Gemini 1.000, 1.736, 0.000, 0.835 — [FLEXI](https://arxiv.org/html/2509.22243v1) (VERIFIED as extracted; Vita1.5 latency may be 4.878 or misrendered).
- Table 3 interrupt (TTR, latency, TSS, model-interrupt TOR, EDS): Moshi 0.462, 2.660, 2.48, 0.390, 0.81; Freeze-Omni 0.539, 1.751, 2.90, 0.535, 1.84; Vita1.5 0.226, 4.016, 0.75, 0.000, 1.72; Gemini 0.935, 1.766, 4.51, 0.000, 2.19 — [FLEXI](https://arxiv.org/html/2509.22243v1) (VERIFIED as extracted).
- Judge: GPT-4o for TSS, EDS and backchannel annotation; no validation against human raters reported — [FLEXI](https://arxiv.org/html/2509.22243v1) (VERIFIED absence).
- Human baseline: none reported — [FLEXI](https://arxiv.org/html/2509.22243v1) (VERIFIED absence).
- Code: the text links https://github.com/ChristineCHEN274/FLEXI. That repo was not opened (UNVERIFIED) — [FLEXI](https://arxiv.org/html/2509.22243v1).

SyncLLM (arXiv 2409.15594; Veluri et al., Meta and University of Washington)
- The abstract says time is integrated into Llama3-8b so the model runs synchronously with the real-world clock, targeting full-duplex dialogue with quick turn-taking, overlap and backchanneling. The abstract's latency figure is "up to 240 ms" of internet-scale latency in simulation. Chunk size, metric definitions and human-timing comparison were not in the text read — [SyncLLM abs](https://arxiv.org/abs/2409.15594) (VERIFIED abstract only).
- Open weights status: UNVERIFIED.

MinMo (arXiv 2501.06282): SNIPPET-ONLY. Search summary says it reports average turn-taking latency of about 89 to 449 ms for the assistant across datasets. Not opened; open-weights status UNVERIFIED — [MinMo](https://arxiv.org/pdf/2501.06282).

Other 2025 to 2026 full-duplex systems appearing in search results, SNIPPET-ONLY, not opened, no metrics verified: D2 (arXiv 2610.17124), DiffuPlex (2610.12214), Context Spanning (2609.33443), TASTE2 (2609.08956), "An LLM Is All You Need" (2611.14774), "How Should LLMs Listen While Speaking?" (2605.10199), Chronological Thinking (2510.05150). PersonaPlex appears only as a row in TACT (UNVERIFIED beyond that row).

Full-Duplex-Bench v3 tool-use benchmark (arXiv 2604.04847): SNIPPET-ONLY. Search summary gives Gemini Live 3.1 latency 4.25 s with 78.0% turn-take rate, and GPT-Realtime Pass@1 0.600. Task-completion latency, not turn-taking latency. Out of scope for the turn-taking benchmark, but it is the repo's "v3" — [arXiv 2604.04847](https://arxiv.org/pdf/2604.04847).

Search-result definitional conflict (SNIPPET-ONLY, lower weight than the paper text): one summary paraphrases the v1 latency as onset of the first assistant word relative to the end of user input. The paper text (v1 page) defines it as end of user speech to start of model response. The paper text governs.

### Inferences
- TACT is the first benchmark in this set that compares its metric against human judgments and includes a human topline. Its binary metrics correlate poorly with human judgments (0.46 and 0.39), so a binary-only gate such as FDB's TOR is weaker evidence than a validated composite (my inference from its validity table).
- FLEXI's tiers are the only explicit latency thresholds found in these benchmarks, but their origin is not stated in the text read (my inference).

### Gaps
- SyncLLM metric definitions and results: not read.
- TACT code and supplementary data: release not confirmed.
- FLEXI latency-tier source and code repo: not checked.
- MinMo and the other 2025 to 2026 systems: no metric verification.

## Key Question 6: Benchmarks using human conversation as ground truth, and human turn-gap distributions

### Takeaway
Only TACT and TurnBench (from the prior pass) report human-human reference statistics and a human topline in this set. Full-Duplex-Bench v1 uses human backchannel data as a distribution reference but reports no human performance. v1.5, v2 and FLEXI use no human baseline. The most-cited human gap figures are Stivers et al. (2009): a cross-language median of +100 ms and a mean of +208 ms, not 200 ms as often quoted.

### Cited Findings
- Stivers et al. 2009 (PNAS): ten languages (Danish, Ākhoe Hai‖om, Lao, Italian, English, Korean, Dutch, Yélî-Dnye, Tzeltal, Japanese). Mean response offset +208 ms for the full dataset; cross-language median +100 ms; language medians 0 to +300 ms; overall mode 0 ms; Italian overlaps 17% — [PMC2705608](https://pmc.ncbi.nlm.nih.gov/articles/PMC2705608/) (VERIFIED, prior pass).
- Stivers: on-time judgements of silence: about 200 ms in Danish and Lao, 36 ms in Japanese, 83 ms in Tzeltal — [PMC2705608](https://pmc.ncbi.nlm.nih.gov/articles/PMC2705608/) (VERIFIED, prior pass).
- TurnBench (arXiv 2608.25218, 25 Aug 2026): smooth floor transfers begin a "median 151 ms before the current turn ends" — [arXiv abs](https://arxiv.org/abs/2608.25218) (VERIFIED, prior pass). Language coverage UNVERIFIED.
- TACT: human-human corpora as data, human topline composite 0.86, and floor-transfer offsets "concentrate around 200 ms" from prior literature (see Key Question 5) — [TACT](https://arxiv.org/html/2609.27372).
- FDB v1: human backchannel distribution from ICC (118 listeners, 28.33 min) as Q; no human performance baseline — [v1](https://arxiv.org/html/2503.04721v1).
- FDB v1.5: "human-like repair" 1.5 s or less, no cited source — [v3](https://arxiv.org/html/2507.23159v3) (text VERIFIED; source UNVERIFIED).
- Moshi: 230 ms human average cited in intro, attributed to Stivers in the WebFetch summary; mismatch with Stivers' reported means (see Key Question 4) — [paper](https://arxiv.org/html/2410.00037).

### Inferences
- A human turn-gap distribution is not a single number. Language, question-answer versus general turns, and the mean-versus-median choice all change the answer by 100 to 200 ms (my inference from Stivers).
- The 230 ms figure in Moshi's paper should be treated as unsourced until its citation is checked.

### Gaps
- Human turn-gap figures for English general (non-question) turns with audio timing: not found in this pass.
- Stivers per-language table: not in the text read.
- Heldner and Edlund (2010): still SNIPPET-ONLY from the prior pass.

## Key Question 7: Candidate acceptance criteria for a Posthumous-style voice system, and what does not transfer

Context. The team's notes describe Posthumous as a streaming cascade with hands-free auto-send, in a Vietnamese setting (memory notes). The duplex-model benchmarks test a different architecture. The criteria below are the metrics that apply to a cascade: endpointing, barge-in, backchannel handling, and response start. Labels follow the convention: SOURCED = a number taken from a source; DERIVATION = my calculation from sourced numbers; NEEDS HUMAN BASELINE = no source gives it.

### Takeaway
Use metric definitions from FDB v1 and v1.5 exactly as written, not the labels in the newer papers. Candidate gates are mostly DERIVATIONS from best-observed duplex systems, not human-calibrated. The only human-anchored response-gap figures are Stivers (English and other languages, not Vietnamese). Before any gate is adopted, a human-human run on a matched probe set in Vietnamese is needed. TACT's validity study argues against a binary-only gate.

### Candidate criteria

| Criterion | Metric and definition source | Candidate threshold | Basis | Label |
|---|---|---|---|---|
| Response start after end of user turn (non-overlap) | FDB v1 smooth-turn latency definition | Median at or below 0.30 s, per-language check | Stivers median range 0 to +300 ms; cross-language median +100 ms; best FDB v3 Moshi 0.265 s | SOURCED range; threshold DERIVATION |
| Backchannel should not take the turn | FDB v1 backchannel TOR (ICC) | At or below 0.10 | Best observed 0.091 (Gemini Live) | DERIVATION; no human baseline |
| False takeover during 0.4 to 1.0 s user pause | FDB v1 pause TOR | At or below 0.10 | Best observed 0.255 synthetic, 0.310 Candor; no system meets it | DERIVATION; no system in FDB passes; cascade endpointer is the main lever |
| Stop after barge-in | FDB v1.5 stop latency | At or below 0.30 s | Best observed 0.18 to 0.23 s (GPT-4o Realtime, talking-to-others and background) | DERIVATION from best system |
| Takeover on real interruption | FDB v1 interruption TOR; v1.5 Respond share | TOR at or above 0.95; Respond at or above 0.75 | Best observed TOR 1.000 (Moshi); Respond 0.78 (GPT-4o Realtime) | DERIVATION |
| Judge quality | FDB v2 turn-taking fluency 1 to 5; FDB v1 GPT score 0 to 5 | Do not gate on judge scores alone | Judge not validated against humans in FDB or FLEXI; TACT validity ρ for binary metrics is 0.46 and 0.39 | Recommendation |

Acceptance on the TACT composite is not transferable: it averages four categories with weights not published, and the human topline is 0.86 on that scale. A Vietnamese probe set would need its own human topline.

Suggested testable structure (my recommendation)
- Run the FDB v1 and v1.5 metric definitions on a Vietnamese probe set with the same clip types (pause, backchannel, interruption, background speech). Compare against a human-human run on the same probes. Gate on the relative margin to human, not on the absolute numbers above.
- Keep a judged score, but report it alongside a binary metric with a human-rated validity check, as TACT does.

### What does not transfer
- Moshi 160 ms theoretical and 200 ms practical: model-internal, measured on an L4 GPU, not a product latency that includes ASR, LLM, TTS or tools. Method for 200 ms not stated.
- All FDB numbers: English CANDOR clips; ChatTTS and CosyVoice synthetic speech; GPT-4o judges; snapshot model versions (for example gemini-2.0-flash-live-001 in v1.5), which may be out of date by 2026.
- Stivers 2009: question-answer focus in its main claims, ten languages, no Vietnamese, and 2009 corpora. Use the median and the language range, not the mean.
- TurnBench 151 ms and TACT 200 ms floor-transfer offset: English-dominant or unmeasured in these sources; do not apply to Vietnamese without a check.
- FLEXI 150 ms and 400 ms tiers: origin unverified.
- TACT human topline 0.86 and composite: specific to TACT's composite and its corpora.

### Gaps
- No Vietnamese human turn-gap or overlap baseline found (consistent with the prior pass).
- No human baseline for false-cut, stop latency, takeover after barge-in or backchannel-ignored rate in any source here, except TACT's composite topline.
- The FDB v1.5 1.5 s repair statement has no source.

## Corrections and confirmations to the existing notes

Confirmed in this pass
- FDB v1 definitions: backchannel under 1 s and under 2 words; TO binary; TOR as mean; smooth latency computed when TO = 1; interruption TOR ideal 1 — confirmed on the v1 page.
- FDB v3 table values for Moshi (pause 0.985, backchannel TOR 1.000, interruption latency 0.257) — confirmed by the v2 June table, which matches v3.
- Repo "Thresholds: none stated" — confirmed in the README text.
- Moshi 160 ms theoretical, 200 ms practical, 80 ms Mimi frame, no time-to-first-audio in the text read — confirmed.
- Stivers and the 0 to +300 ms range — not re-opened here; consistent with the prior pass.

Corrected or flagged
- Naming: "Full-Duplex-Bench v3" in the existing Moshi section means arXiv 2503.04721v3, not the repo's v3 (tool-use benchmark). Rename it "FDB arXiv v3 (Aug 2025)" in the existing note.
- v1 table (March 2025) differs from v2 and v3 for Moshi and others. The existing note's claim that the v1 table was "not checked" is now partly resolved: v2 and v3 agree; v1 is conflicting and unreliable as extracted.
- Backchannel frequency direction conflicts: the v1 page reads higher as better, the v3 page says "not automatically better". The existing note uses the v3 reading. Flag as unresolved until the PDF is checked.
- Pause clip definitions differ across versions. v1 has 897 Candor pause clips with internal pauses of 0.6 to 1.5 s, which may be inverted. v3 has 216 clips with 0.4 to 1.0 s. The existing v3-based figures are correct for v3 only.
- Moshi's intro human reference of 230 ms is attributed to Stivers in the fetch summary, but the Stivers mean is 208 ms. The existing note does not name the source; it should flag this as unsourced.
- JSD "0 to 1" depends on log base (base 2). The existing note quotes the range without this caveat.

Not confirmed in this pass (carried from the prior pass)
- v1.5 table values, scenario sizes, the 1.5 s repair statement, and the July 2025 original date.
- v2 metrics, judge model, Fast/Slow pacing, and ACL 2026 revision.
- TurnBench statistics and dates.
- Pipecat Smart Turn and LiveKit turn-detector statements (not re-checked; both still SNIPPET-ONLY).

## Source register (as observed, this pass)
- arXiv 2503.04721 v1 (6 Mar 2025), v2 (4 Jun 2025), v3 (16 Aug 2025): [v1](https://arxiv.org/html/2503.04721v1), [v2](https://arxiv.org/html/2503.04721v2), [v3](https://arxiv.org/html/2503.04721v3)
- arXiv 2507.23159 v3 (28 Jan 2026): [v3](https://arxiv.org/html/2507.23159v3) (prior pass)
- arXiv 2510.07838 v1 (9 Oct 2025): [v1](https://arxiv.org/html/2510.07838v1) (prior pass)
- arXiv 2410.00037 Moshi: [paper](https://arxiv.org/html/2410.00037); repo: [kyutai-labs/moshi](https://github.com/kyutai-labs/moshi)
- Full-Duplex-Bench repo: [DanielLin94144/Full-Duplex-Bench](https://github.com/DanielLin94144/Full-Duplex-Bench)
- arXiv 2609.27372 TACT (page date 23 Sep 2026): [html](https://arxiv.org/html/2609.27372)
- arXiv 2509.22243 FLEXI v1: [html](https://arxiv.org/html/2509.22243v1)
- arXiv 2409.15594 SyncLLM (abstract only): [abs](https://arxiv.org/abs/2409.15594)
- Stivers et al. 2009: [PMC2705608](https://pmc.ncbi.nlm.nih.gov/articles/PMC2705608/)
- arXiv 2608.25218 TurnBench (prior pass): [abs](https://arxiv.org/abs/2608.25218)
- SNIPPET-ONLY: [arXiv 2604.04847](https://arxiv.org/pdf/2604.04847) (FDB tool-use "v3"); [MinMo arXiv 2501.06282](https://arxiv.org/pdf/2501.06282)
