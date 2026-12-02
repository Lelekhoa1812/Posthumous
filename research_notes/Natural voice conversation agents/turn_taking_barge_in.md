# Turn-taking, endpointing, barge-in and backchannelling in real-time voice agents (as of 2026)

Research date: 2026-12-02. Method: about 17 tool calls (web search plus fetches of primary docs where available). Vendor figures are marked as vendor-stated. Where I could only see search snippets, that is stated. Items I did not verify are listed under Gaps.

## 1. Endpointing: VAD-only vs semantic and model-based turn detection

### Takeaway
Silence-threshold VAD is the baseline everywhere. Production systems now add a learned end-of-turn (EoT) signal on top, because a fixed silence timer either cuts off mid-thought pauses or adds dead air. Most vendors expose a knob that trades early cut-offs against latency, but few publish measured false-cutoff rates.

### Cited Findings
- OpenAI Realtime `server_vad` is the default for speech-to-speech sessions. Its parameters are `threshold`, `prefix_padding_ms` and `silence_duration_ms`. The doc gives no defaults; its example values (0.5, 300, 500 ms) are illustrative only. [OpenAI Realtime VAD guide](https://developers.openai.com/api/docs/guides/realtime-vad)
- OpenAI `semantic_vad` uses a classifier that scores "the probability that the user is done speaking". Low probability means a longer wait, high probability means little or no wait. `eagerness` sets the maximum wait: `auto` equals `medium`, `low` lets the user take their time, and `high` chunks audio as soon as possible. The doc gives no numeric timeouts for these levels. [OpenAI Realtime VAD guide](https://developers.openai.com/api/docs/guides/realtime-vad)
- LiveKit turn detector: the multimodal models `v1` and `v1-mini` add intonation, pitch and rhythm signals on top of VAD, and also read the agent's last message. The doc says a VAD-only system can cut off a user who pauses mid-thought. The older text (LLM-on-transcript) detector is deprecated and slated for removal in Agents SDK 2.0. [LiveKit turn detector docs](https://docs.livekit.io/agents/logic/turns/turn-detector.md)
- LiveKit multimodal languages (14 per the fetched doc): English, Arabic, German, Spanish, French, Hindi, Indonesian, Italian, Japanese, Korean, Dutch, Portuguese, Turkish, Chinese. The text detector lists 14 languages, including Russian and not Arabic. [LiveKit turn detector docs](https://docs.livekit.io/agents/logic/turns/turn-detector.md)
- LiveKit endpointing defaults: `min_delay` 0.5 s and `max_delay` 3.0 s with the standard setup, falling to 0.3 s and 2.5 s with the multimodal detector. The text detector's `alpha` 0.9 applies only in `dynamic` mode. [LiveKit turn detector docs](https://docs.livekit.io/agents/logic/turns/turn-detector.md)
- LiveKit text-detector accuracy (vendor-stated): true-positive rate about 99.3% in most languages. True-negative rate (correctly predicting the user will continue) is 87.0% for English, 85.1% for Italian (lowest), 96.3% for Hindi (highest), and 86–89.4% for most others. [LiveKit turn detector docs](https://docs.livekit.io/agents/logic/turns/turn-detector.md)
- LiveKit fallback: if the full `v1` model fails or times out, a default probability of 1.0 is used (so the turn is not blocked) and the session switches to `v1-mini`. The timeout is about 1 s. [LiveKit turn detector docs](https://docs.livekit.io/agents/logic/turns/turn-detector.md)
- LiveKit text-detector latency: about 50–160 ms per turn on CPU, 396 MB on disk, under 500 MB RAM, base model Qwen2.5-0.5B-Instruct. A PyPI listing (search snippet only) quotes about 25 ms, so the figures conflict. [LiveKit turn detector docs](https://docs.livekit.io/agents/logic/turns/turn-detector.md); [PyPI plugin page](https://pypi.org/project/livekit-plugins-turn-detector)
- Pipecat Smart Turn v3.2: an audio-native model (not transcript-based) built on Whisper Tiny with a linear classifier head, about 8M parameters. It takes 16 kHz mono PCM, up to 8 s per turn. CPU int8 version about 8 MB, GPU fp32 about 32 MB. Vendor-stated latency is "as little as 10 ms on some CPUs, and under 100 ms on most cloud instances", and about 65 ms on a Pipecat Cloud 1x instance. Supports 23 languages. Training data is public on Hugging Face. [Smart Turn repo](https://github.com/pipecat-ai/smart-turn); [Hugging Face model card](https://huggingface.co/pipecat-ai/smart-turn-v3); [Daily launch post](https://www.daily.co/blog/announcing-smart-turn-v3-with-cpu-inference-in-just-12ms/) (search snippet)
- Smart Turn accuracy: the README gives no test-set accuracy and no per-language breakdown. The only comparison is qualitative: the fp32 version is about 1% more accurate than int8. [Smart Turn repo](https://github.com/pipecat-ai/smart-turn)
- Deepgram Flux (EoT in the STT stream): quickstart and migration guide cite about 260 ms EoT at p50 with default settings (vendor-stated; search snippet only). Launch figures (search snippet only) put p90 at about 1 s and p95 at about 1.5 s. `eot_threshold` ranges 0.5–1.0, default 0.7; higher means fewer false triggers and slightly more latency. `EagerEndOfTurn` events let the LLM start early. [Deepgram Flux configuration](https://developers.deepgram.com/docs/flux/configuration); [Deepgram Flux launch](https://deepgram.com/blog/introducing-flux-conversational-speech-recognition) (search snippets)
- Deepgram EoT evaluation (27 Oct 2025, vendor study): over 100 hours of human-human conversation, with forced-alignment refinement of labels. Matching uses sequence alignment, not time windows, which raised precision and recall by 3–5 points absolute across the models tested. Flux start-of-turn false-positive rate is about 1–2% or less, and its start-of-turn latency is within about 100–200 ms of a typical first-word duration. The text gives no per-model precision, recall, or percentile figures. [Deepgram evaluation blog](https://deepgram.com/blog/evaluating-end-of-turn-detection-models)
- AssemblyAI Universal-Streaming (current turn-detection doc): the model checks after silence whether the speaker has finished or is pausing mid-thought. Entity-aware endpointing (for phone numbers, emails, spelled names) is on by default. Defaults by mode: `min_turn_silence` is 128 ms (`min_latency`), 128 ms (`balanced`), 512 ms (`max_accuracy`), and 640 ms with speaker labels. `max_turn_silence` is 640 ms, 1280 ms, 2560 ms, and 768 ms with speaker labels. Manual mode allows 10000 ms. Values below 320 ms have no effect on `assemblyai-stt-3-7-realtime`. Parameters can be changed mid-stream with `UpdateConfiguration`. [AssemblyAI turn detection](https://www.assemblyai.com/docs/streaming/turn-detection)
- AssemblyAI `end_of_turn_confidence_threshold`: sources conflict. One AssemblyAI page and Vapi give 0.7. The streaming API reference and a Telnyx page give 0.4. A migration guide (search snippet) marks it deprecated for the Universal-3 Pro models, which use punctuation-based turn detection. The fetched turn-detection page does not mention this parameter. [AssemblyAI streaming docs](https://assemblyai.com/docs/streaming/universal-streaming) (search snippet)
- Gemini Live API: automatic activity detection exposes start and end sensitivity, `prefix_padding_ms` and `silence_duration_ms`. Disabling it moves turn boundaries to the client through manual activity signals. Sources conflict on the `silence_duration_ms` range: a Google forum reply says max 2000 ms, DeepWiki gives 500–10000 ms, and a Google Cloud example uses 100 ms. I could not confirm the official limit. [Gemini Live API capabilities guide](https://ai.google.dev/gemini-api/docs/live-guide) (search snippets)

### Inferences
- The field has converged on two layers: fast acoustic or VAD endpointing for a provisional cut, then a learned EoT check that can hold the turn open. LiveKit, AssemblyAI, Deepgram and OpenAI `semantic_vad` all work this way, in different forms.
- No vendor publishes a comparable false-cutoff rate on the same test set. Vendor numbers (LiveKit TNR, Deepgram precision and recall, Smart Turn) cannot be ranked against each other.
- For a reminiscence user who pauses mid-thought, a model-based EoT with a long `max` silence (AssemblyAI `max_accuracy` 2.5 s, LiveKit `max_delay` 2.5–3.0 s) is a safer default than a 500 ms silence timer. This is a design inference, not a measured result.

### Gaps
- Silero VAD and WebRTC VAD: no sourced threshold, latency or accuracy numbers gathered in this pass.
- OpenAI `eagerness` timeouts: no numeric values in the official guide. Not found elsewhere.
- Gemini official parameter ranges and defaults: unresolved (see above).
- Smart Turn accuracy and LiveKit multimodal accuracy: no published test-set numbers located (LiveKit points to an external eot-bench leaderboard, not fetched).

## 2. Barge-in: detecting real interruptions, truncating playback, keeping state consistent

### Takeaway
OpenAI's Realtime API handles barge-in automatically when VAD is on, but the WebSocket client must stop playback and send `conversation.item.truncate` with the played duration. WebRTC does this server-side. Sources for distinguishing interruptions from backchannels and noise are thin in this pass.

### Cited Findings
- OpenAI: "Realtime API handles interruptions when VAD is enabled." On interruption the API cancels the current response and starts a new one. [OpenAI Realtime conversations guide](https://developers.openai.com/api/docs/guides/realtime-conversations)
- OpenAI WebRTC or SIP: the server tracks output audio and truncates unplayed audio automatically on user interruption. [OpenAI Realtime conversations guide](https://developers.openai.com/api/docs/guides/realtime-conversations)
- OpenAI WebSocket: on `input_audio_buffer.speech_started`, the client must stop playback immediately, discard queued audio, and record how many ms of the item the user heard. It then sends `conversation.item.truncate` with the item ID, content index and `audio_end_ms` (example: `audio_end_ms: 1500`). It need not wait for `response.done` (status `cancelled`) before stopping playback or sending the truncation. [OpenAI Realtime conversations guide](https://developers.openai.com/api/docs/guides/realtime-conversations)
- OpenAI truncation limitation: truncation removes unplayed audio and its transcript, but does not produce a precisely aligned truncated transcript. [OpenAI Realtime conversations guide](https://developers.openai.com/api/docs/guides/realtime-conversations)
- OpenAI push-to-talk: WebSocket uses stop-playback plus truncate. WebRTC/SIP uses `output_audio_buffer.clear`, which also truncates the conversation. [OpenAI Realtime conversations guide](https://developers.openai.com/api/docs/guides/realtime-conversations)
- OpenAI `interrupt_response` is a session flag (only in conversation mode in the examples). Its default is not stated on the VAD page. [OpenAI Realtime VAD guide](https://developers.openai.com/api/docs/guides/realtime-vad)
- LiveKit: the turn detector page describes end-of-turn prediction and fallback. It has no dedicated false-interruption or barge-in section. [LiveKit turn detector docs](https://docs.livekit.io/agents/logic/turns/turn-detector.md)

### Inferences
- A cut-off in the playback layer and a truncate event in the state layer must both happen. Otherwise the model believes the user heard speech they did not hear.
- Echo cancellation is a prerequisite for barge-in on speakers. Without it, the agent's own voice triggers VAD. The OpenAI guide covers WebRTC playback but says nothing on echo. Browser WebRTC echo cancellation is the likely default route, but I did not verify this against a source.

### Gaps
- How systems separate a real interruption from a backchannel ("mm-hm") or a cough: no sourced method found. Full-Duplex-Bench (see section 3) is the likely place to check.
- Echo cancellation requirements and numbers: not sourced.
- Whether LiveKit, Pipecat or Deepgram implement a minimum-interruption-duration or word-count rule: not verified in this pass.

## 3. Backchannels and listening cues

### Takeaway
Full-duplex models (Moshi) model both speakers in parallel and can produce listening sounds natively. Turn-based pipelines have to inject backchannels heuristically. I found no measured evidence in this pass that backchannels improve perceived naturalness.

### Cited Findings
- Moshi (Défossez et al., 2024, arXiv:2410.00037): models its own speech and the user's speech as parallel streams, removing explicit speaker turns. The abstract names overlapping speech, interruptions and interjections as cases turn-based pipelines handle poorly. Theoretical latency 160 ms, practical 200 ms. "Inner Monologue" predicts time-aligned text tokens before audio tokens, which the authors say improves linguistic quality. Backchannels are not discussed specifically in the abstract. The page shows a CC BY-NC-SA 4.0 licence icon; verify the terms and the separate code licence on the repo. [Moshi arXiv](https://arxiv.org/abs/2410.00037)
- Full-Duplex-Bench (Lin et al., ASRU 2025, arXiv:2503.04721): an automatic, reproducible benchmark covering pause handling, backchanneling, turn-taking and interruption management. The abstract page gives no results. [Full-Duplex-Bench arXiv](https://arxiv.org/abs/2503.04721)
- Voice Activity Projection (Inoue et al., 2024, arXiv:2401.04868): a real-time system that maps two-channel dialogue audio directly to future voice activity, using CPC, self-attention and cross-attention. Claimed to run on CPU with little loss. No quantitative results appear in the abstract. [VAP arXiv](https://arxiv.org/abs/2401.04868)

### Inferences
- VAP-style models predict who will speak next continuously from both channels, which is the mechanism needed to time backchannels. Whether production voice agents use this is unverified.
- For heuristic backchannels in turn-based systems, the likely design is a short acknowledgement triggered after a sustained user utterance with no EoT, but this is my inference and has no sourced evidence here.

### Gaps
- Sesame and other conversational-speech systems: not searched.
- Evidence that backchannels improve perceived naturalness: none located.
- Skantze's turn-taking review: not fetched in this pass.
- Full-Duplex-Bench headline results: not fetched (needs the full paper).

## 4. Human conversation baselines

### Takeaway
The cross-linguistic gap between turns is around 200 ms. Overlap is short and avoided. Latency above roughly 300–500 ms reads as hesitation, but I did not find a sourced threshold for the latter in this pass.

### Cited Findings
- Stivers et al. (PNAS, 2009): across 10 languages, turn transitions cluster near a mode of 0–200 ms, with a general avoidance of overlap and minimal silence. Popular accounts give an average gap of about 200 ms. The paper describes cross-language variation within a range of about 250 ms around the mean. Secondary accounts (Scientific American, National Geographic) quote Danish at about 470 ms and Japanese at about 7 ms; check these against the PNAS paper before citing. The sample was restricted to question-answer sequences, so the figure describes those transitions. [PubMed record](https://pubmed.ncbi.nlm.nih.gov/19553212/); [PMC full text](https://pmc.ncbi.nlm.nih.gov/articles/PMC2705608)
- Denials are delivered about 100–500 ms slower than confirmations, significant in 7 of 10 languages (Stivers, as summarised in a secondary account). [PMC full text](https://pmc.ncbi.nlm.nih.gov/articles/PMC2705608) (search snippet)

### Inferences
- Voice agents that respond within about 200–300 ms of the user's end are matching human baselines. Systems at 1 s or more (Deepgram p90 and p95 figures above) are well beyond it, which is why eager EoT and speculative LLM calls matter.
- Dispreferred responses (for example "no") are slower by design in humans. An agent that answers "no" faster than "yes" is less natural. This is an inference.

### Gaps
- Overlap rates per conversation (percentage of turns overlapped): not sourced.
- Perceived latency thresholds for voice agents (the point at which users see the agent as laggy): not sourced in this pass. The 500 ms figure in my inferences is an assumption, not a finding.

## 5. Long pauses in reminiscence and storytelling (older adults, grieving users)

### Takeaway
Not researched in this pass. This is the largest gap for the product context. Current systems' defaults are tuned for short command-style turns, so long mid-thought pauses are the main failure mode.

### Cited Findings
- No sourced findings. The model-based EoT systems above (LiveKit, AssemblyAI, OpenAI `semantic_vad`) are designed to hold turns open on incomplete utterances. Their behaviour on long pauses in older or bereaved speakers is unmeasured in the sources I saw.

### Inferences
- Set the maximum silence (AssemblyAI `max_turn_silence`, LiveKit `max_delay`, OpenAI `eagerness: low`) to long values for this use case, and test with recordings of real reminiscence speech.
- Avoid barge-in on short sounds during reminiscence: a sigh or a pause filler should not cut the user off.

### Gaps
- Research on speech timing in older adults and in grief: not searched.
- Whether any vendor offers a profile for slow or hesitant speakers: not verified.

## Open-source components a TypeScript/Next.js product could adopt

Licences are as reported in the sources above. Verify before adoption.

| Component | Language and runtime | Licence (as reported) | Notes |
|---|---|---|---|
| Pipecat Smart Turn v3.2 | Model file (ONNX); Pipecat is Python | BSD-2-Clause (model card) | Small CPU model, 23 languages, no published accuracy. Could run via ONNX in Node (inference, not tested). |
| LiveKit turn detector (text, deprecated) | Python plugin, shared inference server | Plugin Apache-2.0; model under LiveKit Model License | Text model deprecated. Multimodal `v1-mini` runs locally on CPU (about 310–340 MB). |
| LiveKit Agents | Python and Node.js SDKs (endpointing values in ms in Node) | Apache-2.0 for SDK code (verify) | Provides VAD, turn detection, and interruption handling. |
| Silero VAD | Model | Not verified in this pass | Not researched. |
| Moshi | Python and Rust | CC BY-NC-SA 4.0 on paper (verify code licence) | Non-commercial licence likely blocks commercial use. Verify before any adoption. |
| OpenAI Realtime API | Hosted API (WebRTC recommended for browsers) | Commercial | Built-in `semantic_vad` and truncation. Not open source. |
| Deepgram Flux, AssemblyAI Universal-Streaming | Hosted APIs | Commercial | EoT is part of the STT stream. |

## Sources not fetched or verified in this pass
- The Gemini Live API official reference (only search snippets and forum posts).
- Deepgram Flux latency figures (search snippets; the evaluation blog text gives no per-model numbers).
- AssemblyAI `end_of_turn_confidence_threshold` default (sources conflict; deprecated for newer models per a snippet).
- LiveKit multimodal accuracy and the eot-bench leaderboard.
- Full-Duplex-Bench results, the Skantze review, and the Sesame model.
