# Engineering practice: end-of-turn detection, echo handling, barge-in and backchannels (as of 2026-12-07)

Scope: public sources only, fetched 2026-12-07. Grades: VERIFIED = source opened and quoted (quotes kept under 15 words; "raw" = fetched with curl, text checked directly); SNIPPET = seen only in a search result or a WebFetch model-extracted summary, not raw-quoted; UNVERIFIED = not opened, or stated without a checkable source. Nothing was upgraded from SNIPPET.

Version anchors used (fetched 2026-12-07): livekit-agents latest GitHub release `livekit-agents@1.9.1`, published 2026-12-02 (GitHub API, VERIFIED). Pipecat latest release `v1.18.0`, published 2026-12-05 (GitHub API, VERIFIED). Smart Turn GitHub README titled "Smart Turn v3.2", latest commit 2026-11-09 (GitHub API, VERIFIED). `pipecat-backchannel` 0.3.3, uploaded 2026-08-10 (PyPI JSON, VERIFIED). W3C Media Capture and Streams, "Candidate Recommendation Draft 19 November 2026" (raw, VERIFIED). MDN MediaTrackConstraints, "last modified on Oct 8, 2026" (raw, VERIFIED).

---

## Key question 1: LiveKit Agents, turn detector, defaults and backchannels

### Takeaway
LiveKit's current turn detector is multimodal (`v1` full model on LiveKit Inference; `v1-mini` runs on CPU). Endpointing defaults are 0.5 s min and 3.0 s max, or 0.3 s and 2.5 s with the multimodal detector. Interruption defaults are `min_duration` 0.5 s and `false_interruption_timeout` 2.0 s. Backchannels are filtered by an adaptive audio model, with 1.0 s cooldowns at turn start and end. Defaults below come from the `livekit/agents` main branch as fetched on 2026-12-07, not from a pinned release.

### Cited findings
- The turn detector has two versions: "the full model, served on LiveKit Inference in every region" (`v1`), and "a lightweight version that runs locally on CPU, free to use in any context" (`v1-mini`). Source: [LiveKit turn detector docs](https://docs.livekit.io/agents/logic/turns/turn-detector.md), undated, fetched 2026-12-07 (raw, VERIFIED).
- Multimodal turn detector requires `livekit-agents` 1.8.12 or later (Python) or `@livekit/agents` 1.10.0 or later (Node.js). Source: same page (raw, VERIFIED).
- Multimodal languages (14): English, Arabic, German, Spanish, French, Hindi, Indonesian, Italian, Japanese, Korean, Dutch, Portuguese, Turkish, Chinese. Source: same page (raw, VERIFIED).
- Self-hosted agents run with `start` use `v1-mini`; cloud and dev-mode agents use `v1`. Full `v1` falls back to `v1-mini` for the rest of the session on errors or timeouts (`local_fallback` defaults to True). Source: same page (raw, VERIFIED).
- No parameter count or numeric accuracy is given for `v1` or `v1-mini`; the page refers to an "eot-bench leaderboard" for accuracy. Source: same page (raw, VERIFIED for absence of figures in the fetched text; the WebFetch summary also reported memory use of about 310 to 340 MB per `v1-mini` copy, SNIPPET only, not raw-checked).
- Endpointing defaults, verbatim from `_ENDPOINTING_DEFAULTS`: `"min_delay": 0.5`, `"max_delay": 3.0`. Streaming defaults `_STREAMING_ENDPOINTING_DEFAULTS`: `"min_delay": 0.3`, `"max_delay": 2.5`. Source: [turn.py, livekit/agents main](https://raw.githubusercontent.com/livekit/agents/main/livekit-agents/livekit/agents/voice/turn.py), fetched 2026-12-07 (raw, VERIFIED).
- Interruption defaults, verbatim from `_INTERRUPTION_DEFAULTS`: `"min_duration": 0.5`, `"min_words": 0`, `"resume_false_interruption": True`, `"false_interruption_timeout": 2.0`, `"backchannel_boundary": (1.0, 1.0)`. Source: same file (raw, VERIFIED).
- Docstring for `false_interruption_timeout`: "Seconds of silence after an interruption before it is classified as false." Source: same file (raw, VERIFIED).
- Mapping of the names in the question: `min_interruption_duration` is now `interruption.min_duration` (0.5 s default). The flat `min_interruption_duration`, `false_interruption_timeout` and `min_endpointing_delay` keyword arguments on `AgentSession` are marked deprecated and are only used when `turn_handling` is not supplied. Source: [agent_session.py, livekit/agents main](https://raw.githubusercontent.com/livekit/agents/main/livekit-agents/livekit/agents/voice/agent_session.py) (WebFetch extraction, SNIPPET; the file was too long to read in full). Note the file's own docstring for `max_endpointing_delay` says 3.0 s, which matches the code.
- Tuning page (undated, raw, VERIFIED): `endpointing.min_delay` default `0.5 seconds`; in VAD mode the turn closes after `max(VAD silence, min_delay)`; `endpointing.max_delay` `3.0 seconds`; `interruption.min_duration` `0.5 seconds`; `interruption.false_interruption_timeout` `2.0 seconds`; `interruption.resume_false_interruption` `True`; `interruption.mode` is `"adaptive"` if available, otherwise `"vad"`. Source: [LiveKit turn-taking tuning](https://docs.livekit.io/agents/logic/turns/tuning.md) (raw, VERIFIED).
- Adaptive interruption handling, LiveKit docs (undated, raw, VERIFIED): "distinguish intentional interruptions (barge-ins) from conversational backchanneling." It is on by default only when the agent is deployed to LiveKit Cloud or runs in dev mode with LiveKit Cloud credentials, the session uses a VAD model, and the session can stop a backchannel before it reaches the LLM. Self-hosted agents outside dev mode must set `interruption.mode` to `"adaptive"`. Source: [adaptive interruption handling](https://docs.livekit.io/agents/logic/turns/adaptive-interruption-handling.md) (raw, VERIFIED). The same page requires Python SDK v1.5.0 or later, or Node.js v1.2.0 or later (VERIFIED).
- Turn-boundary cooldown: "The default start and end cooldown values are `(1.0, 1.0)`." During the first second after the agent starts speaking, adaptive detection is suppressed and VAD-based interruption applies; the end cooldown keeps late transcripts within the last second as real user turns. Source: same page (raw, VERIFIED). The page also warns that at turn start "a user correction or change of mind might be incorrectly filtered out as a backchannel" (raw, VERIFIED).
- Realtime models: the gate is all-or-nothing; "When a backchannel is confirmed, the agent drops the whole turn and clears the buffered audio." Source: same page (raw, VERIFIED).
- LiveKit's adaptive model: "is meant to be used with any spoken language" (raw, VERIFIED; the page also says it may perform better in English).
- LiveKit release date: `livekit-agents@1.9.1` published 2026-12-02 (GitHub API, VERIFIED). Adaptive interruption requires v1.5.0+, so the adaptive defaults only apply on that release line or later.

### Inferences
- The Posthumous barge-in threshold of 500 ms matches LiveKit's documented `interruption.min_duration` default of 0.5 s. LiveKit's default is a duration gate on VAD-detected speech, and it does not by itself separate backchannels. Backchannel separation in LiveKit comes from the adaptive model, which is cloud-only by default and needs VAD. If the Talk room gates barge-in on VAD or energy alone, it corresponds to LiveKit's `mode: "vad"`.
- LiveKit's 1.0 s start cooldown and Posthumous's 1 s echo grace window are similar in size, but the purposes differ. LiveKit's cooldown is for a backchannel classifier. The echo grace is for self-interruption from playback. Do not treat the two as equivalent evidence.
- LiveKit's `false_interruption_timeout` (2.0 s of silence before a barge-in is treated as false, then resume) is the closest published analogue to a duck-and-resume design. No published source found gives a 250 ms ducking constant.

### Gaps
- Pinned defaults per release are not visible on the docs pages; the defaults above are from `main` as fetched on 2026-12-07.
- No public parameter count, training data size, or per-language accuracy for `v1` or `v1-mini`. Only the eot-bench leaderboard is referenced (not opened).
- Public `livekit/agents` docs did not describe echo handling in the turn pages; no LiveKit source on browser echo was found in this pass.

---

## Key question 2: Pipecat, Smart Turn v3, VAD and interruptions

### Takeaway
Pipecat's default user turn stop strategy is Smart Turn v3 (`LocalSmartTurnAnalyzerV3`), per its docs, with Silero VAD at `stop_secs` 0.2. Smart Turn's own `stop_secs` (3.0 s) is a separate silence fallback. On interruption, Pipecat broadcasts an `InterruptionFrame`, cancels in-flight LLM, TTS and transport output, and commits only the text actually spoken to the context. Backchannel filtering in Pipecat is done by a separate Krisp model, not by Smart Turn.

### Cited findings
- Smart Turn v3 architecture: "approximately 8M parameters", built on Whisper Tiny with a linear classifier. CPU build is 8 MB int8; GPU build is 32 MB fp32; 23 languages; BSD-2-Clause. Source: [Smart Turn README](https://raw.githubusercontent.com/pipecat-ai/smart-turn/main/README.md), README "Smart Turn v3.2", latest commit 2026-11-09 (raw, VERIFIED).
- Conflict: Daily's launch post (2025-09-11) says Whisper Tiny "has only 39M parameters" for v3. Source: [Daily, Announcing Smart Turn v3](https://www.daily.co/blog/announcing-smart-turn-v3-with-cpu-inference-in-just-12ms/), datePublished 2025-09-11 (raw JSON-LD, VERIFIED). The 8M and 39M figures are not reconciled in the sources; the 8M figure is the one on the model card and README.
- Hugging Face model card (`pipecat-ai/smart-turn-v3`, raw, VERIFIED): "Params: 8M"; "Checkpoint: 8 MB ONNX (int8 quantized), 32MB ONNX (unquantized)"; licence `bsd-2-clause`; datasets listed as `smart-turn-data-v3.1-train` and `-test`. The GitHub README lists `smart-turn-data-v3.2` datasets instead (raw, VERIFIED). The dataset versions differ between the two.
- Input contract (README, raw, VERIFIED): 16 kHz mono PCM; up to 8 seconds; shorter input padded at the start with zeros; "re-run Smart Turn on the entire turn recording" when the user keeps speaking.
- Design (README, raw, VERIFIED): "Works in conjunction with a lightweight VAD model like Silero, meaning Smart Turn only needs to run during periods of silence."
- Latency: README says about 65 ms on a standard 1x Pipecat Cloud instance using `LocalSmartTurnAnalyzerV3` (raw, VERIFIED). Daily's table (2025 v3 launch, vendor-measured, raw, VERIFIED) gives v3 CPU times of 12.6 ms on AWS c7a.2xlarge, 59.8 ms on c8g.medium, and 94.8 ms on t3.medium, and 3.3 to 6.6 ms on GPUs. The table includes preprocessing (about 3 ms).
- Accuracy (Daily, v3.1 post, datePublished 2025-12-03, raw, VERIFIED): on `smart-turn-data-v3.1-test`, English 88.3% (v3.0), 94.7% (v3.1 8 MB), 95.6% (v3.1 32 MB); Spanish 86.7%, 90.1%, 91.0%. The metric behind "accuracy" is not defined in the post excerpt, and the test set is Daily's own.
- Competitor comparison (Daily, self-reported): Smart Turn v3 8 MB, 23 languages; Krisp 65 MB, English only; Ultravox 1.37 GB, 26 languages (raw, VERIFIED, Daily's own table). Daily says it is working on an open benchmark with the Krisp and Ultravox teams; no joint result was found.
- Default and recommended pipeline (Pipecat docs, raw, VERIFIED): "`TurnAnalyzerUserTurnStopStrategy` with `LocalSmartTurnAnalyzerV3` is the **default** user turn stop strategy" from v0.0.102. Source: [Pipecat Smart Turn overview](https://docs.pipecat.ai/api-reference/server/utilities/turn-detection/smart-turn-overview.md), undated, fetched 2026-12-07. The docs also reference v0.0.85 (for `LocalSmartTurnAnalyzerV3`) and v0.0.102, while the current release is v1.18.0 (2026-12-05). The version references are therefore stale in parts of the docs.
- Pipecat speech-input guide (undated, raw, VERIFIED): VAD defaults `start_secs=0.2` and `stop_secs=0.2`; the example configures `confidence=0.7`, `min_volume=0.6`. Source: [Pipecat speech input](https://docs.pipecat.ai/pipecat/learn/speech-input.md). Quote: "Built-in STT P99 latency values are measured with `stop_secs=0.2`."
- Smart Turn parameters (Pipecat docs, raw, VERIFIED): `SmartTurnParams.stop_secs` default 3.0 ("Duration of silence in seconds required before triggering a silence-based end of turn"), `pre_speech_ms` 500.0, `max_duration_secs` 8.0. Recommended VAD `stop_secs` 0.2, "which is the default value" (raw, VERIFIED).
- Fallback (raw, VERIFIED): "if a turn is classified as incomplete but silence continues for longer than `stop_secs`, the turn is automatically marked as complete."
- User turn timing (raw, VERIFIED): `SpeechTimeoutUserTurnStopStrategy` `user_speech_timeout` default 0.6 s; `user_turn_stop_timeout` default 5.0 s (safety net). Source: [Pipecat user turn strategies](https://docs.pipecat.ai/api-reference/server/utilities/turn-management/user-turn-strategies.md), undated.
- Turn completeness (raw, VERIFIED): Smart Turn can be combined with `FilterIncompleteUserTurnStrategies` or `ClassifierUserTurnStrategies` so that "a turn like 'I'd go to Japan because I love' stays open" until the user finishes or a timeout passes. Source: [Pipecat speech input](https://docs.pipecat.ai/pipecat/learn/speech-input.md).
- Interruption behaviour (Pipecat interruptions doc, undated, raw, VERIFIED): "Interruptions are **enabled by default**." On interruption, "every processor cancels its current work", the LLM completion is cancelled mid-stream, TTS clears its buffers, and the transport flushes unplayed audio. "The bot goes silent within roughly one audio write." Source: [Pipecat interruptions](https://docs.pipecat.ai/pipecat/fundamentals/interruptions.md).
- Context after cut (raw, VERIFIED): "**Only the words that were actually spoken.**" Text that never played never reaches the assistant context.
- Interruption with no transcript (raw, VERIFIED): by default the LLM runs once so the bot asks the user to repeat (`empty_user_turn`).
- Word gate (raw, VERIFIED): `MinWordsUserTurnStartStrategy(min_words=3)`; "The `min_words` threshold only applies when the bot is actively speaking."
- Speech over the bot (raw, VERIFIED): with `enable_interruptions=False`, "speech over the bot is still transcribed and processed as a normal user turn"; mute strategies are the way to discard it.
- Eager and void answers (raw, VERIFIED): if the user speaks again before the turn ends, an eager LLM answer is void and is cancelled by an `InterruptionFrame`.
- VAD deprecation (search snippet, SNIPPET): `VADAnalyzer` deprecated since 1.8.0 and removed in 2.0.0. Not opened.
- Stop-secs default conflict (search snippet, SNIPPET): an older Speech Input guide version listed a `stop_secs` default of 0.8; the current page lists 0.2 (raw, VERIFIED for 0.2 only).

### Inferences
- Pipecat's published design uses two timers: VAD `stop_secs` 0.2 s gates when Smart Turn is consulted, and a 3.0 s silence fallback ends a turn Smart Turn says is incomplete. The Posthumous Talk room should have an equivalent pair to be comparable. Pipecat's documentation says Smart Turn should run only during silence and be re-run on the whole turn after more speech. A browser implementation that runs the ONNX model on every frame would depart from this guidance.
- Pipecat's interruption model is binary (interrupt or not) and it does not publish a barge-in duration or a ducking constant. Its only barge-in shaping knobs are `min_words` (only while the bot speaks), a Krisp model, and mute strategies.
- Pipecat's "bot goes silent within roughly one audio write" sets a practical latency target for the barge-in path; the Posthumous 250 ms ducking would sit between that and LiveKit's 2 s resume timer.

### Gaps
- No public Pipecat or Daily source documents Smart Turn's false-cut or missed-turn rate on a shared benchmark. The Daily v3.1 accuracy table is self-reported and undefined. A third-party talk summary (search snippet, SNIPPET, not opened) gave 58.9% recall and 68.4% precision for "Smart Turn v3" on 357 samples; not used as fact.
- No public source found for running Smart Turn in onnxruntime-web (browser). The public docs cover Python `LocalSmartTurnAnalyzerV3` and a local `predict_endpoint()` path. The ONNX file names in third-party wrappers were not verified.
- Pipecat's `VADUserTurnStartStrategy` barge-in timing is not documented beyond the defaults above.

---

## Key question 3: Browser echo constraints and echo leaking into barge-in

### Takeaway
MDN and W3C define `echoCancellation`, `noiseSuppression` and `autoGainControl` as track constraints. W3C says `echoCancellation: true` means the browser decides what is removed, and that the browser "MUST" cancel at least the WebRTC-sourced audio. The spec does not promise cancellation of audio the page plays through Web Audio or media elements. Community reports say that cancellation of page-generated audio is inconsistent by browser. Public guidance from Deepgram (undated, fetched 2026-12-07) treats platform AEC as the first step.

### Cited findings
- MDN, `echoCancellation`: "A ConstrainBooleanOrDOMString object specifying whether or not echo cancellation is preferred and/or required, and if supported, what type." Source: [MDN MediaTrackConstraints](https://developer.mozilla.org/en-US/docs/Web/API/MediaTrackConstraints) (last modified Oct 8, 2026; raw, VERIFIED).
- MDN, `noiseSuppression`: "A ConstrainBoolean which specifies whether noise suppression is preferred and/or required." `autoGainControl`: "A ConstrainBoolean object which specifies whether automatic gain control is preferred and/or required." (same page, raw, VERIFIED).
- MDN default values: the page text I extracted states no default values for these three constraints (VERIFIED for absence on the fetched text, but not confirmed against the full page sections).
- W3C, `echoCancellation` (Candidate Recommendation Draft, 19 November 2026, raw, VERIFIED): "`true` means that the UA decides what audio will be removed from the signals recorded by the microphone."
- W3C (same, raw, VERIFIED): "`true` MUST attempt to cancel at least as much as 'remote-only' and SHOULD attempt to cancel as much as 'all'."
- W3C enum (same, raw, VERIFIED): `"remote-only"` removes sound from incoming audio sourced from WebRTC RTCPeerConnections; `"all"` attempts "to remove all sound being played by the system from the input signal of the microphone."
- W3C `MediaTrackSupportedConstraints` (same, raw, VERIFIED): the "defaulting to true" text in that dictionary refers to whether a UA reports the constraint as supported, not to the value a constraint takes. Do not read it as a default for `echoCancellation`.
- Chrome blog on native echo cancellation (post references Chrome M68; no publication date shown; raw, VERIFIED): Chrome's software canceller "uses an internal loopback to get the playout audio to cancel." It also says `getSettings()` reports which canceller was picked (`echoCancellationType`, experimental). Source: [Chrome for Developers, More native echo cancellation](https://developer.chrome.com/blog/more-native-echo-cancellation).
- Deepgram, Audio preprocessing and barge-in (undated, fetched 2026-12-07, raw, VERIFIED): "Platform-level echo cancellation has direct access to both the microphone and speaker output, so time alignment is handled automatically." Recommends `getUserMedia({ audio: { echoCancellation: true } })` as "the easiest and most effective first step." Source: [Deepgram, audio preprocessing and barge-in](https://developers.deepgram.com/guides/deep-dives/audio-preprocessing-barge-in.md).
- Deepgram (same, raw, VERIFIED): having the agent speak an opening greeting "helps the AEC calibrate before the customer responds."
- Deepgram (same, raw, VERIFIED): noise suppression can reduce false barge-ins but can clip "names, 'yes,' 'no,' and single-word answers"; "Always test without preprocessing first."
- Deepgram (same, raw, VERIFIED): comparing STT output against the TTS text just spoken, and discarding a match, is a software-only way to handle residual echo.
- Deepgram's adaptive echo page (undated, raw, VERIFIED): "Most browsers and communication apps enable adaptive echo cancellation by default." Source: [Deepgram voice agent echo cancellation](https://developers.deepgram.com/docs/voice-agent-echo-cancellation.md).
- Community reports (search snippets only, SNIPPET, not opened): Chrome and Edge cancel only audio played through their own WebRTC path; a developer reported self-interruption loops when agent audio was scheduled through `AudioContext`; one open-source project uses a 300 ms guard after agent speech; a Samsung-specific self-talk loop was reported in a forum (anecdotal).
- Vendor claim (search snippet, UNVERIFIED): neural VAD with AEC cuts false positive barge-ins by up to 92% versus energy VAD. Not opened; not used.

### Inferences
- The W3C text means that browser AEC is not a guaranteed reference for page-generated speech. Posthumous's barge-in logic should not assume that `echoCancellation: true` removes its own TTS, unless the TTS path is verified on the target browsers.
- The Chrome and Deepgram sources together suggest that the most reliable configuration is to play TTS through the same audio path the browser uses for cancellation, check `getSettings()` on the mic track at runtime, and measure self-interruption on each target browser. Those are inferences from the sources, not tested results.
- Noise suppression is a separate trade-off. Public guidance says it helps false barge-ins from background speech but can clip short words such as "yes" and "no", which matter in a barge-in gate.
- A fixed grace window (Posthumous 1 s; community example 300 ms) is a blunt guard. Public sources treat it as a fallback after AEC and verification, not a substitute for them. A longer window also suppresses real barge-ins at the start of a reply.

### Gaps
- No W3C or MDN statement gives defaults for the value of `echoCancellation`, `noiseSuppression` or `autoGainControl`. UNVERIFIED.
- No LiveKit or Pipecat docs page on browser echo was opened in this pass.
- No public measurement of echo-induced false barge-in rates in browsers was found.
- The Firefox AEC weakness claim comes only from a search summary (SNIPPET).

---

## Key question 4: Backchannel production and barge-in in other frameworks

### Takeaway
Most open frameworks suppress backchannels rather than generate them: LiveKit (adaptive model with cooldowns), NVIDIA NeMo Voice Agent (phrase list, suppressed only while the bot speaks), and Pipecat (Krisp VIVA strategy). The one open generator found is the community `pipecat-backchannel` package (0.3.3). It plays short clips only on pauses the turn model reads as incomplete, with a 0.7 s minimum speech, 2.5 s cooldown and 0.8 fire probability. No published overlap or false-backchannel evaluation was found for any of them.

### Cited findings
- LiveKit: adaptive mode "stop[s] a backchannel before it reaches the LLM" (raw, VERIFIED, adaptive interruption page). Cooldown defaults `(1.0, 1.0)` (raw, VERIFIED, turn.py).
- NVIDIA NeMo Voice Agent, Turn Taking and Backchannels (Nightly docs, undated, raw, VERIFIED): "A phrase is suppressed **only while the bot is speaking**." Suppressed phrases are pushed upstream wrapped in parentheses, "without entering the LLM context or triggering an interruption." Anything longer than the phrase list still interrupts after `max_buffer_size` completed words (default 2). Source: [NVIDIA NeMo Voice Agent, turn taking and backchannels](https://docs.nvidia.com/nemo/labs-voice-agent/about/core-concepts/speech-pipeline/turn-taking-backchannels.md). Shipped list: 78 phrases. "Only English is supported."
- NVIDIA (raw, VERIFIED): `bot_stop_delay` default 0.5 s, because "a value that is too small lets a trailing 'okay' from the user start a new LLM turn."
- Pipecat Backchannel, community package (docs undated; PyPI 0.3.3 uploaded 2026-08-10; tested with Pipecat 1.6.0; raw, VERIFIED): "It plays short continuers ('mhm', 'yeah', 'right') on pauses that the turn model reads as incomplete." "A backchannel takes no turn: every frame passes through unchanged, and nothing reaches the LLM context." Clips are recorded once from the pipeline's TTS and cached. Source: [Pipecat Backchannel docs](https://docs.pipecat.ai/api-reference/server/extensions/pipecat-backchannel.md) and [PyPI pipecat-backchannel](https://pypi.org/project/pipecat-backchannel/).
- Pipecat Backchannel parameters (raw, VERIFIED): `min_speech_before_eligible_s` 0.7 ("Ignore pauses this soon after a turn starts"); `cooldown_s` 2.5; `fire_probability` 0.8 ("Below 1.0, or it sounds mechanical"); own VAD `vad_start_secs` 0.2 and `vad_stop_secs` 0.2; `volume` 0.6 ("a backchannel belongs underneath the person who still has the floor").
- Pipecat Backchannel cost (raw, VERIFIED): "Expect roughly 2x that inference while the user speaks, and measure before a large deployment."
- Pipecat Backchannel status (raw, VERIFIED): "Community-maintained integration... Pipecat does not test or officially support it."
- Pipecat Krisp VIVA interruption prediction (raw, VERIFIED): `KrispVivaIPUserTurnStartStrategy` "distinguish[es] genuine user interruptions from backchannels"; default `threshold` 0.5; requires the Krisp SDK and a key. Source: [Pipecat user turn strategies](https://docs.pipecat.ai/api-reference/server/utilities/turn-management/user-turn-strategies.md).
- Pipecat interruptions (raw, VERIFIED): backchannel handling is "Filter out backchannels with a model", or use `min_words`; "Disabling interruptions does not ignore the user."
- Deepgram Flux interrupt (raw, VERIFIED): on barge-in, "stop local playback immediately"; `Interrupt` returns the text heard, which should be fed back to the LLM; "frames that arrive after you send `Interrupt`... Drop them." Source: [Deepgram Flux TTS interrupt handling](https://developers.deepgram.com/docs/flux-tts/interrupt-handling.md), undated.
- Twilio, Turn Detection for ConversationRelay (dateModified 2026-11-18, raw, VERIFIED): "Turn Detection affects only when the turn ends. Turn Detection doesn't change how Conversation Relay detects interruptions." Source: [Twilio turn detection](https://www.twilio.com/docs/voice/conversationrelay/turn-detection.md). The Twilio TwiML attributes `interruptSensitivity` and `ignoreBackchannel` appear only in search summaries (SNIPPET, not opened).
- Deepgram (search snippet, SNIPPET): energy-based barge-in cannot separate backchannels from real interruptions; the blog post was not opened.
- Vocode: no documentation found on interruption or backchannel handling (UNVERIFIED; the search returned no Vocode pages).
- Daily: no Daily-hosted barge-in guidance was found; Pipecat is Daily-led, but the Pipecat docs are the only interruption docs fetched.

### Inferences
- The common published sequence is: VAD proposes a barge-in; a gate (duration, word count, phrase list, or a model) decides; a cooldown or boundary window limits the gate near turn start and end; playback is flushed; and only spoken text is kept in context. Posthumous's 500 ms duration gate plus 250 ms ducking is one variant of this.
- Generated backchannels in the community package fire only on pauses, not during continuous speech, and gate on time (0.7 s, 2.5 s cooldown) and probability (0.8). Overlap is limited by volume (0.6) and cooldown, not by a measured overlap test. Posthumous's hands-free mode should be checked against this design if it adds acknowledgements.
- Phrase-list suppression (NVIDIA) and model suppression (LiveKit, Krisp) both assume the bot is speaking. NVIDIA's `bot_stop_delay` shows that a short tail is needed after playback ends, because buffered client audio can outlast the server's stop signal.

### Gaps
- No open framework publishes an overlap-timing evaluation for generated backchannels.
- Vocode and Daily-specific guidance were not found.
- The Twilio interruption attributes and the Deepgram backchannel claim are SNIPPET only.

---

## Key question 5: Documented false-interruption and false-cut figures

### Takeaway
Published figures are few, vendor-reported, and use undisclosed or vendor-owned test sets. The most specific is LiveKit's adaptive barge-in result (2026-03-19): 86% precision and 100% recall at 500 ms overlap, and 51% of VAD-based barge-ins rejected, with no method given. Smart Turn v3.1 reports 94.7% English accuracy on Daily's test set, with the metric undefined. Deepgram's false positive figure (about 1 to 2%) applies to speech-start detection in Flux, not barge-in. No independent false-cut rate was found.

### Cited findings
- LiveKit, adaptive interruption handling (published 2026-03-19; raw, VERIFIED): "86% precision and 100% recall (at 500 ms overlap speech)"; "Rejects 51% of VAD-based barge-ins (false positives avoided)"; "Detects true barge-ins faster than VAD in 64% of cases"; "Completes inference in 30 ms or less"; "Median audio duration needed to trigger interruption: 216 ms". The post says the model was tested on "a held-out dataset" and that the dataset covers "hundreds of hours" of speech. No test-set size, method or model size is given. Source: [LiveKit blog, adaptive interruption handling](https://livekit.com/blog/adaptive-interruption-handling).
- Smart Turn v3.1 (Daily, 2025-12-03; raw, VERIFIED): English 94.7% (8 MB) and 95.6% (32 MB); Spanish 90.1% and 91.0%, on `smart-turn-data-v3.1-test`. The metric is not defined in the excerpt. Source: [Daily, Improved accuracy in Smart Turn v3.1](https://www.daily.co/blog/improved-accuracy-in-smart-turn-v3-1/).
- Deepgram, evaluating end-of-turn detection models (2025-10-27; raw, VERIFIED): changing from time-based to sequence-alignment scoring "we saw 3-5% absolute increases in precision and recall across models," including "Pipecat Smart Turn, LiveKit EOU." This shows that reported precision and recall depend on the scoring method. Source: [Deepgram, evaluating end-of-turn detection models](https://deepgram.com/blog/evaluating-end-of-turn-detection-models.md).
- Deepgram (same post, raw, VERIFIED): Flux "exhibits a low false positive rate ≲ 1-2%" for start-of-turn detection. This is for Flux STT, not for barge-in gating in a TTS pipeline.
- Third-party talk summary (search snippet, SNIPPET, not opened): 58.9% recall and 68.4% precision for "Smart Turn v3" over 357 samples. Not used as fact.
- LiveKit's tuning page: "Agent cuts users off mid-thought" and "interrupted by short acknowledgments" are the symptoms it lists, with the options that address each (raw, VERIFIED). No rate is given.

### Inferences
- No source gives a comparable false-cut or false-interruption rate across LiveKit, Pipecat and Smart Turn on a shared dataset. Any comparison with Posthumous's Talk room must use Posthumous's own labelled audio.
- The Deepgram scoring result suggests that a false-cut number is sensitive to how overlap and timing are scored (for example, a 500 ms overlap window). Any Posthumous metric should state its scoring rule.

### Gaps
- No independent false-cut or false-interruption rate for Smart Turn, LiveKit EOU, or the LiveKit adaptive model.
- No published echo-induced false barge-in rate.
- Vendor-only metrics throughout; test sets are not public for the LiveKit numbers.

---

## Source register (date or version, grade)

| Source | Date or version | Use |
|---|---|---|
| LiveKit `turn.py`, `_ENDPOINTING_DEFAULTS` and `_INTERRUPTION_DEFAULTS` (raw) | livekit/agents main, fetched 2026-12-07; latest release livekit-agents@1.9.1 (2026-12-02) | VERIFIED |
| LiveKit turn-taking tuning docs (raw) | undated, fetched 2026-12-07 | VERIFIED |
| LiveKit turn detector docs (raw) | undated, fetched 2026-12-07 | VERIFIED |
| LiveKit adaptive interruption docs (raw) | undated, fetched 2026-12-07 | VERIFIED |
| LiveKit blog, adaptive interruption | 2026-03-19 | VERIFIED |
| Pipecat speech input docs (raw) | undated, fetched 2026-12-07; latest pipecat release v1.18.0 (2026-12-05) | VERIFIED |
| Pipecat interruptions docs (raw) | undated, fetched 2026-12-07 | VERIFIED |
| Pipecat user turn strategies docs (raw) | undated, fetched 2026-12-07 | VERIFIED |
| Pipecat Smart Turn overview docs (raw) | undated; cites v0.0.85 and v0.0.102 | VERIFIED |
| Pipecat Backchannel docs (raw) and PyPI | docs undated; 0.3.3 uploaded 2026-08-10; tested with Pipecat 1.6.0 | VERIFIED |
| Smart Turn GitHub README (raw) | "v3.2", latest commit 2026-11-09 | VERIFIED |
| Smart Turn Hugging Face card (raw) | undated; lists datasets v3.1 | VERIFIED |
| Daily, Smart Turn v3 launch | 2025-09-11 | VERIFIED |
| Daily, Smart Turn v3.1 | 2025-12-03 | VERIFIED |
| Deepgram, evaluating EOT models (raw) | 2025-10-27 | VERIFIED |
| Deepgram, audio preprocessing and barge-in; echo cancellation; Flux interrupt (raw) | undated, fetched 2026-12-07 | VERIFIED |
| NVIDIA NeMo Voice Agent, turn taking and backchannels (raw) | Nightly docs, undated | VERIFIED |
| Twilio turn detection for ConversationRelay (raw) | dateModified 2026-11-18 | VERIFIED |
| W3C Media Capture and Streams (raw) | Candidate Recommendation Draft, 19 November 2026 | VERIFIED |
| MDN MediaTrackConstraints (raw) | last modified 2026-10-08 | VERIFIED |
| Chrome, More native echo cancellation (raw) | references Chrome M68; no date shown | VERIFIED |
| Search snippets (Vocode, Twilio attributes, Krisp/Pipecat VAD deprecation, community echo reports, third-party Smart Turn summary, vendor 92% claim) | not opened | SNIPPET or UNVERIFIED |

## Overall gaps
- Vocode and Daily-specific barge-in documentation were not found.
- No public browser deployment reference for Smart Turn (onnxruntime-web).
- No public false-cut rate on a shared benchmark for any of these systems.
- MDN and W3C default values for the echo constraints are not stated in the fetched text.
- Pipecat docs mix v0.0.x and 1.x references; the 1.x API is the current one.
- The Posthumous Talk room settings (500 ms barge-in, 250 ms ducking, 1 s echo grace) were taken from the brief and were not checked against the repository in this pass.
