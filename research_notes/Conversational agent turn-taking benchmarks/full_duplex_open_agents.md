# Full-duplex and open voice conversational agents: turn-taking, backchannel, barge-in and latency

Research date: 2026-12-07. Public sources only. Method: WebFetch and WebSearch, 14 tool calls.

**Grading.** VERIFIED means the page or paper was opened through WebFetch and the quoted phrase (under 15 words) appears in the returned text. Quotes come from WebFetch's extraction, not a byte-level check against the PDF, so table values are "as extracted". SNIPPET means the claim appears only in a WebSearch result and was not opened. UNVERIFIED means inference, memory, or demo-only behaviour.

**Coverage caveat.** The newest source found is Full-Duplex-Bench v3 (16 Aug 2025). No 2026 source on Moshi, Sesame or Pi was surfaced, so the "as of 2026-12-07" state of these systems is not established.

## Key Question 1: Moshi (Kyutai) — what the paper and repo report

### Takeaway
Moshi is a fully duplex speech-text model that always listens and always generates. The paper reports a theoretical latency of 160 ms. The repo reports 200 ms practical overall latency on an L4 GPU. The paper's read sections give no time-to-first-audio figure. In the independent Full-Duplex-Bench (2025), Moshi takes over the turn often, including on user backchannels.

### Cited Findings
- arXiv posting dates: v1 17 Sep 2024, v2 2 Oct 2024. Authors include Défossez, Mazaré, Orsini, Royer, Pérez, Jégou, Grave, Zeghidour — [arXiv 2410.00037](https://arxiv.org/abs/2410.00037) (dates VERIFIED)
- Abstract: "with a theoretical latency of 160ms, 200ms in practice" — [arXiv 2410.00037 HTML](https://arxiv.org/html/2410.00037) (VERIFIED, 17 Sep 2024 / 2 Oct 2024)
- Abstract, on pipeline systems: "their complexity induces a latency of several seconds between interactions" — [arXiv 2410.00037 HTML](https://arxiv.org/html/2410.00037) (VERIFIED)
- Introduction: latency "lower than the 230 ms average in natural conversations measured over 10 languages" — [arXiv 2410.00037 HTML](https://arxiv.org/html/2410.00037) (VERIFIED)
- §3.3.1: "Both its initial frame size and overall stride correspond to 80ms"; §3.4.1 frame rate 12.5 Hz — [arXiv 2410.00037 HTML](https://arxiv.org/html/2410.00037) (VERIFIED)
- §5.3 ablations, as extracted: a delay pattern gives "a theoretical latency of 8 timesteps, which amounts to 640ms"; this is reduced to 240 ms; the minimum with Mimi tokens is 80 ms; the final model uses acoustic delay 1 "for a theoretical latency of 160ms" — [arXiv 2410.00037 HTML](https://arxiv.org/html/2410.00037) (VERIFIED)
- Conclusion: "a 160ms theoretical latency able to follow complex multi-turn conversations across 5 minutes" — [arXiv 2410.00037 HTML](https://arxiv.org/html/2410.00037) (VERIFIED)
- Repo (undated in fetched copy): "practical overall latency as low as 200ms on an L4 GPU"; "80ms for the frame size of Mimi" — [kyutai-labs/moshi](https://github.com/kyutai-labs/moshi) (VERIFIED). The repo does not say how the 200 ms was measured.
- Always-on design: "it always listens and always generates sound, either speech or silence" — [arXiv 2410.00037 HTML](https://arxiv.org/html/2410.00037) (VERIFIED). Also "Moshi can speak and listen at all time" (§3.4.4) (VERIFIED).
- Overlap: "This design allows for our model to handle overlapping speech turns." (Fig. 4 caption, §3.4.3) — [arXiv 2410.00037 HTML](https://arxiv.org/html/2410.00037) (VERIFIED)
- Overlap in the paper's Table 9 (generated dialogues, 1,000 samples, not live users; values as extracted): Moshi at temperature 1.0 gives Overlap 4.1 s, Pause 7.0 s, Gap 4.5 s, against ground truth Overlap 3.3 s, Pause 6.4 s, Gap 4.2 s. The cascaded baseline row has Overlap 0.0 s and Pause 0.0 s — [arXiv 2410.00037 HTML](https://arxiv.org/html/2410.00037) (VERIFIED as extracted; check units and aggregation against the PDF)
- Backchannels, in the introduction: "non-interrupting interjections such as “OK” or “I see”" — [arXiv 2410.00037 HTML](https://arxiv.org/html/2410.00037) (VERIFIED). Training instructions say "Use a lot of backchanneling." (§4.3) (VERIFIED). The paper reports no backchannel evaluation in the text read.
- Full-Duplex-Bench v3 (16 Aug 2025), Table III, as extracted: Moshi backchannel TOR (ICC) 1.000, against dGSLM 0.691, Freeze-Omni 0.636 and Gemini Live 0.091. Backchannel frequency 0.001. Quote: "Moshi frequently takes over the turn, resulting in a high TOR." — [arXiv 2503.04721 HTML](https://arxiv.org/html/2503.04721v3) (VERIFIED as extracted)
- Full-Duplex-Bench v3, interruption: Moshi interruption TOR 1.000, GPT-4o score 0.765, latency 0.257 s; Freeze-Omni latency 1.409 s; Gemini Live 1.183 s. Quote: "Moshi responds promptly but yields a lower GPT-4o score (0.765)" — [arXiv 2503.04721 HTML](https://arxiv.org/html/2503.04721v3) (VERIFIED as extracted)
- Full-Duplex-Bench v3, pauses: Moshi synthetic pause TOR 0.985; "The end-to-end models (dGSLM and Moshi) tend to interrupt more often" — [arXiv 2503.04721 HTML](https://arxiv.org/html/2503.04721v3) (VERIFIED as extracted)
- Echo, in training: "We emulate echo from Moshi into the user's microphone"; the echo is applied "with a probability of 30%"; the scale is sampled in [0, 0.2] and the delay in 100 to 500 ms — [arXiv 2410.00037 HTML](https://arxiv.org/html/2410.00037) (VERIFIED)
- Echo, in the client: the web UI "provides additional echo cancellation"; the command-line client "does not perform any echo cancellation" — [kyutai-labs/moshi](https://github.com/kyutai-labs/moshi) (VERIFIED)
- Inner monologue: the model "model[s] the textual representation of its own speech" and "it acts as a prefix to the generation of semantic tokens" (§3.4.4). "We do not use the textual representation corresponding to the stream of the user" — [arXiv 2410.00037 HTML](https://arxiv.org/html/2410.00037) (VERIFIED). Its stated purpose is linguistic quality, not turn-taking.
- Frame and codec: Mimi processes 24 kHz audio, down to a 12.5 Hz representation at 1.1 kbps — [kyutai-labs/moshi](https://github.com/kyutai-labs/moshi) (VERIFIED)
- Licences: code MIT (Python) and Apache (Rust backend); weights CC-BY 4.0 — [kyutai-labs/moshi](https://github.com/kyutai-labs/moshi) (VERIFIED)
- The GitHub README says the PyTorch version needs "a GPU with a significant amount of memory (24GB)" — [kyutai-labs/moshi](https://github.com/kyutai-labs/moshi) (VERIFIED)

### Atomic behaviour spec (Moshi)
- **When it speaks:** each 80 ms frame, the model chooses speech or silence. No separate endpointing or turn-detection module is described (UNVERIFIED inference from the "always listens" design).
- **Backchannels while the user talks:** it does not yield to short acknowledgements. In Full-Duplex-Bench it takes over on almost every backchannel (TOR 1.000). This is an offline, automatic measurement, not a live-user test.
- **Interruption (barge-in):** it keeps generating when user audio arrives, and its interruption latency is low (0.257 s in Full-Duplex-Bench). Its interruption score is weaker (0.765). Barge-in is not a separate mechanism in the paper (UNVERIFIED inference).
- **Echo:** training augmentation only. The web client adds echo cancellation; the CLI does not. No echo-robustness evaluation was found (see Gaps).
- **Latency:** 160 ms theoretical, 200 ms practical on an L4 (repo). Time to first audio is not reported.

### Inferences
- The 200 ms figure has no described method in the sources read, so treat it as a repo claim.
- Full-Duplex-Bench suggests Moshi's frequent turn-taking on backchannels comes from the always-speak design. The paper gives no direct evidence on this (UNVERIFIED).

### Gaps
- Time to first audio: no figure found in the sections read.
- The method behind the repo's 200 ms practical figure: not found.
- The last ~43,700 characters of the arXiv HTML (after character 200,000) were not read. They may hold more evaluation or appendix material.
- No echo-robustness or live-user evaluation found.
- Full-Duplex-Bench results come from automatic metrics and may not match live use.

## Key Question 2: Sesame (CSM and its published material)

### Takeaway
Sesame's open material does not publish turn-taking, backchannel, interruption or latency measurements. The February 2025 post names latency as a problem ("time-to-first-audio scales poorly") and names fully duplex models as a future direction. The open CSM model is a text-to-speech generator, not a conversational agent. Its demo's pause and interruption behaviour is UNVERIFIED.

### Cited Findings
- Sesame research post "Crossing the uncanny valley of conversational voice", published 27 Feb 2025 — [sesame.com research post](https://www.sesame.com/research/crossing_the_uncanny_valley_of_voice) (date VERIFIED)
- "Conversational dynamics: natural timing, pauses, interruptions and emphasis." — same post (VERIFIED). Interruptions are listed as a dynamic only; the post does not describe a mechanism.
- "Human conversations are a complex process involving turn taking, pauses, pacing, and more." (Limitations) — same post (VERIFIED)
- "the time-to-first-audio scales poorly" and "this delay is problematic in a real-time scenario." (technical post). The extracted text does not name the system under discussion, so this is not clearly about CSM or the demo — same post (VERIFIED)
- Future direction: "fully duplex models that can implicitly learn these dynamics from data" — same post (VERIFIED)
- Limitation: "it can only model the text and speech content in a conversation" — same post (VERIFIED)
- Post figures: about one million hours of predominantly English audio; model sizes Tiny (1B backbone, 100M decoder), Small (3B, 250M), Medium (8B, 300M); audio frame rate 12.5 Hz; the second CMOS study used the previous 90 seconds of audio and text as context — same post (VERIFIED as extracted)
- The post reports no latency in milliseconds — same post (VERIFIED absent from extraction)
- The CSM repo ([SesameAILabs/csm](https://github.com/SesameAILabs/csm)) has dated notes: 13 Mar 2025 (1B variant released) and 20 May 2025 (native in Hugging Face Transformers 4.52.1). Both dates VERIFIED.
- CSM is "primarily text-to-speech, with optional audio segments as context. It is not a speech-to-speech or conversational model." (VERIFIED, paraphrased from extraction). Input is text plus optional context segments; output is WAV. Architecture: Llama backbone with a smaller audio decoder producing Mimi codes. Licence Apache-2.0. ([SesameAILabs/csm](https://github.com/SesameAILabs/csm), VERIFIED)
- "CSM sounds best when provided with context." — [SesameAILabs/csm](https://github.com/SesameAILabs/csm) (VERIFIED)
- "A fine-tuned variant powers Sesame's interactive voice demo, but the open-source model is not described as that demo." — [SesameAILabs/csm](https://github.com/SesameAILabs/csm) (VERIFIED)
- The CSM README does not mention latency, real-time use, turn-taking, interruption or streaming (VERIFIED absent from extraction).

### Atomic behaviour spec (Sesame)
- **When it speaks:** not documented for the open model, which generates audio on request. Turn-taking in the demo is UNVERIFIED.
- **Backchannels:** not mentioned in the post or the repo (VERIFIED absent). Behaviour in the demo is UNVERIFIED.
- **Interruption and echo:** not described in any fetched source. Demo behaviour is UNVERIFIED. I did not watch a demo video or test the demo.
- **Latency:** no figures published in the post or repo.

### Verified vs demo
- Verified from documents: the post's qualitative statements, the model sizes and dataset size, the repo's licence and scope.
- Demo-only (UNVERIFIED): anything about how the live demo handles pauses, interruptions or latency.

### Inferences
- The open CSM model cannot handle turn-taking on its own. Any turn-taking in Sesame's demo must come from an unpublished system layer (UNVERIFIED).
- The post's future-direction statement implies the system it describes is not yet fully duplex (inference from the quote above; UNVERIFIED).

### Gaps
- No Sesame paper on the conversational system was located. I did not search for a CSM technical report in this pass.
- No published latency or turn-taking evaluation was found.

## Key Question 3: Pi (Inflection) voice mode

### Takeaway
No official Inflection or Pi documentation on voice turn-taking, interruption or backchannels was found. The only fetched source is a July 2023 launch article, which has no mechanics. Treat Pi's behaviour as unknown.

### Cited Findings
- Maginative, 8 Jul 2023, reports Pi's voice launch on iOS: "Users can now have natural back-and-forth chats with Pi" — [Maginative](https://www.maginative.com/article/pi-now-lets-you-talk-back-and-forth-with-ai-like-you-would-with-a-friend) (date and quote VERIFIED)
- The same article mentions "six voice options available" and describes the feature as "fluid voice conversations". It does not mention interruption, turn-taking, backchannels, listening behaviour or latency. (VERIFIED absent from extraction)
- A Featurebase user request asks for interruption support in a voice chat and mentions Pi. It is a user request, not a confirmed Pi feature — [Featurebase request](https://kin.featurebase.app/p/preemptive-voice-mode-necessities) (SNIPPET)
- Search for Pi interruption and backchannel behaviour returned only generic voice-agent material (SNIPPET)

### Atomic behaviour spec (Pi)
- **When it speaks, backchannels, interruption, echo, latency:** not documented in any source opened. UNVERIFIED.

### Inferences
- None beyond the statement that Pi's behaviour is unknown from public sources.

### Gaps
- Inflection's own product pages and release notes were not opened.
- No 2024 to 2026 documentation of Pi's voice mode was found.
- I did not check whether Pi's voice product has changed since 2023.
- No Pi demo video was viewed. Any demo-based claim would be UNVERIFIED.

## Key Question 4: Fully duplex versus cascaded, and the implications

### Takeaway
Moshi is the only one of the three verified as fully duplex. Sesame's post implies its current system is not yet fully duplex. Pi's design is unknown. Duplex designs push turn-taking into the model, which gives less external control. Cascaded designs keep grounding and control in the pipeline, but cannot overlap speech by construction.

### Cited Findings
- Moshi: "Moshi is full duplex and can exploit all the information from the user" — [arXiv 2410.00037 HTML](https://arxiv.org/html/2410.00037) (VERIFIED, 17 Sep 2024 / 2 Oct 2024)
- Moshi's simulated multi-stream finetuning: "it contains no overlap, and the stream of an inactive speaker is perfectly silent" (§4.4) — [arXiv 2410.00037 HTML](https://arxiv.org/html/2410.00037) (VERIFIED)
- Sesame: "fully duplex models that can implicitly learn these dynamics from data" listed as future direction — [sesame.com research post](https://www.sesame.com/research/crossing_the_uncanny_valley_of_voice) (VERIFIED, 27 Feb 2025)
- Cascaded baseline in Moshi's Table 9 has zero overlap (as extracted) — [arXiv 2410.00037 HTML](https://arxiv.org/html/2410.00037) (VERIFIED as extracted)

### Atomic behaviour summary (for the three systems and a cascaded reference)

| Behaviour | Moshi (fully duplex) | Sesame CSM (open model) | Pi | Cascaded reference (Moshi paper baseline) |
|---|---|---|---|---|
| Who decides when to speak | Model, per 80 ms frame (speech or silence) | Not applicable: TTS only | Unknown | External: pipeline endpointing |
| Backchannels during user speech | Speaks over them; TOR 1.000 in Full-Duplex-Bench | Not described | Unknown | Not modelled by the pipeline |
| Interruption | Keeps generating; 0.257 s latency in Full-Duplex-Bench | Not described; demo UNVERIFIED | Unknown | Pipeline-controlled |
| Echo | Training augmentation; client echo cancellation in web UI only | Not described | Unknown | Not described |
| Published latency | 160 ms theoretical; 200 ms practical (repo, L4 GPU) | None | None | Overlap 0.0 s in Table 9 (cascade cannot overlap) |

### Inferences (UNVERIFIED)
- **Grounding:** Moshi's grounding is in audio tokens and its own inner-monologue text. The paper says it does not use the user's text stream, so user-side grounding has no text handle.
- **Controllability:** a duplex model has no separate endpointing policy to tune, which limits external control over turn timing. A cascade lets you place a turn detector, guardrails and tool calls between ASR and the LLM.
- **Cascade cost:** a cascade cannot overlap speech without extra machinery. This matches the zero overlap in the paper's baseline row.

### Gaps
- No public head-to-head latency comparison between a duplex model and a cascade on the same live task was found.
- Pi's architecture is unknown from public sources.

## Key Question 5: Open turn-taking models and libraries

### Takeaway
The open turn-detector options found are Pipecat Smart Turn (v2 and v3) and LiveKit's end-of-utterance model (v0.4.1-intl recommended, v1.2.2-en English), plus the third-party p99lab/turn-1. Apart from the benchmark paper, these were found only through search snippets and were not opened. The benchmark is the only source here I verified.

### Cited Findings
- Full-Duplex-Bench, [arXiv 2503.04721](https://arxiv.org/html/2503.04721v3): v3 dated 16 Aug 2025 (VERIFIED). Scope: "pause handling, backchanneling, turn-taking, and interruption" (SNIPPET from search summary). The paper is reported as accepted at ASRU 2025 (SNIPPET). It evaluates dGSLM, Moshi, Freeze-Omni and Gemini Live; it does not evaluate Sesame or GPT-4o-realtime (VERIFIED). Code: DanielLin94144/Full-Duplex-Bench on GitHub (SNIPPET).
- Pipecat Smart Turn ([github.com/pipecat-ai/smart-turn](https://github.com/pipecat-ai/smart-turn)): described as an open-source native-audio model for deciding when a voice agent should respond (SNIPPET).
  - [pipecat-ai/smart-turn-v2](https://huggingface.co/pipecat-ai/smart-turn-v2): wav2vec2-based, about 94.8M parameters, 14 languages (SNIPPET)
  - [pipecat-ai/smart-turn-v3](https://huggingface.co/pipecat-ai/smart-turn-v3): ONNX, 8M parameters, int8 about 8 MB, unquantised about 32 MB (SNIPPET). The GitHub README says v3 uses a Whisper Tiny base with a linear classifier (SNIPPET).
  - Inference about 65 ms per the README, on a standard 1x Pipecat Cloud instance (SNIPPET). Pipecat local analyser: LocalSmartTurnAnalyzerV3, from v0.0.85 (SNIPPET). Input 16 kHz mono PCM, up to 8 s (SNIPPET).
  - Conflict: the older [pipecat-ai/smart-turn](https://huggingface.co/pipecat-ai/smart-turn) page lists wav2vec2-bert, 0.6B parameters, BSD-2-Clause licence (SNIPPET). The current production checkpoint is unclear from these results.
- LiveKit turn detector ([livekit/turn-detector on Hugging Face](https://huggingface.co/livekit/turn-detector)):
  - Open-weights end-of-utterance model based on Qwen2.5-0.5B-Instruct. Multilingual recommended variant v0.4.1-intl; English-only variant v1.2.2-en, deprecated. Uses up to 6 turns of history, truncated to 128 tokens. Runs on CPU (SNIPPET).
  - Model licence: LiveKit Model License. Plugin code: Apache-2.0 (SNIPPET).
  - Plugin package: [livekit-plugins-turn-detector](https://pypi.org/project/livekit-plugins-turn-detector) on PyPI, with versions 1.3.x to 1.5.1 seen in results (SNIPPET).
  - Conflict: the model card gives about 50 to 160 ms latency for the multilingual model; a PyPI page gives about 25 ms (SNIPPET). Check the artefact before relying on either number.
  - LiveKit docs on adaptive interruption handling say it can "distinguish true interruptions from conversational backchanneling" (SNIPPET, from search summary of docs.livekit.io)
- Third-party: [p99lab/turn-1](https://huggingface.co/p99lab/turn-1). Its self-reported benchmark gives LiveKit Turn Detector v1 "9.9% false cut-offs at 300 ms" (SNIPPET). This is the publisher's own claim and is not independently verified.

### Inferences (UNVERIFIED)
- Pipecat Smart Turn and LiveKit's detector are end-of-turn (endpointing) models. They sit beside VAD in a cascaded pipeline. They are not full-duplex models.
- Duplex systems like Moshi do not need these detectors, because the model makes the timing decision itself.

### Gaps
- No independent benchmark compares these turn detectors.
- I did not open the model cards or repos for any turn detector, so version pins and latency numbers are unconfirmed.
- Silero VAD was not searched in this pass.
- No 2026 releases were checked for any of these libraries.
- No turn-taking documentation from agent platforms was checked.
