# Commercial realtime voice APIs: turn-taking behaviour (OpenAI Realtime / ChatGPT voice; Google Gemini Live)

Research date: 2026-12-07. Public sources only.

## Method and grading

- Grades: VERIFIED = page opened with WebFetch on 2026-12-07 and the stated text returned. Caveat: WebFetch returns a model-processed extraction, not raw HTML, so quotes are as extracted. SNIPPET = search result text only, page not opened. UNVERIFIED = memory or inference.
- Quotes are kept under 15 words. Where a page shows no date, this is stated.
- Tool budget was exceeded (about 25 calls). Causes: OpenAI and Google docs redirected to new hosts, and the OpenAI realtime reference page is about 1.04M characters, so the defaults were read in slices.

## Key question 1: OpenAI end-of-turn parameters and defaults

### Takeaway
The silence_duration_ms default is resolved: 500 ms, server_vad only. Defaults for threshold (0.5), prefix_padding_ms (300 ms), eagerness ("auto") and VAD on by default are all stated. The VAD guide does not state defaults for threshold, prefix_padding_ms, silence_duration_ms, create_response or interrupt_response; the API reference does. That is a documentation inconsistency, not a conflict in values.

### Cited Findings
- Default VAD mode is server_vad: "For sessions and models that support VAD, the default value is `server_vad`." VERIFIED. Source: [OpenAI Realtime VAD guide](https://developers.openai.com/api/docs/guides/realtime-vad), no date shown, fetched 2026-12-07.
- VAD is on by default: "voice activity detection (VAD) enabled" is the default. VERIFIED. Source: [OpenAI Realtime conversations guide](https://developers.openai.com/api/docs/guides/realtime-conversations), no date shown, fetched 2026-12-07.
- silence_duration_ms: "Defaults to 500ms." Applies to server_vad only. VERIFIED. Source: [OpenAI Realtime client events reference](https://developers.openai.com/api/reference/resources/realtime/client-events) and [OpenAI Realtime reference](https://developers.openai.com/api/reference/resources/realtime), no date shown, fetched 2026-12-07. Both fetches agree. The VAD guide gives 500 only in an example config, not labelled as a default. SNIPPET (search result) also reports 500 ms.
- silence_duration_ms description: "Duration of silence to detect speech stop (in milliseconds)." VERIFIED (same reference page).
- threshold: "Activation threshold for VAD (0.0 to 1.0), this defaults to 0.5." Server_vad only. VERIFIED (client events reference). The VAD guide says "A higher threshold will require louder audio to activate the model." and uses 0.5 in an example, without labelling it a default. VERIFIED (VAD guide).
- prefix_padding_ms: "Defaults to 300ms." Description: "Amount of audio to include before the VAD detected speech." Server_vad only. VERIFIED (client events reference).
- eagerness (semantic_vad only): default "auto", equivalent to "medium". Schema line: `eagerness: optional "low" or "medium" or "high" or "auto" (default: "auto")`. VERIFIED (realtime reference, slice 100k-200k, and VAD guide: "`auto` is the default value, and is equivalent to `medium`.").
- eagerness meanings: low "will let the user take their time to speak." high "will chunk the audio as soon as possible." VERIFIED (VAD guide). The page does not describe medium separately.
- semantic_vad has no silence_duration_ms parameter. Stated in the reference table (VERIFIED, client events reference). The SNIPPET source (search result) also says silence_duration_ms applies only to server_vad.
- create_response: default true. Description: "Whether or not to automatically generate a response when a VAD stop event occurs." Both modes. VERIFIED (client events reference, extraction). Conflict: the VAD guide states no default for create_response or interrupt_response. The reference is the more specific source, so the value true is recorded, but it is graded VERIFIED only on the extraction.
- interrupt_response: default true. server_vad: "Whether or not to automatically interrupt (cancel) any ongoing response." semantic_vad: "Whether or not to automatically interrupt any ongoing response." VERIFIED (client events reference, extraction).
- create_response and interrupt_response are "only used in speech-to-speech conversations." In transcription sessions "VAD only controls how audio is chunked." VERIFIED (VAD guide).
- Manual turn control: set turn_detection to null, then send input_audio_buffer.commit, response.create and input_audio_buffer.clear yourself. VERIFIED (conversations guide).
- Keep VAD but suppress auto responses: set create_response and interrupt_response to false, then use response.create. VERIFIED (conversations guide).
- Changelog: "Realtime API Beta was deprecated and removed from the API" (May 12, 2026). Changelog: GPT-Realtime-2 released May 7, 2026; GPT-Realtime-2.1 Jul 6, 2026 with "improved ... silence and noise handling, and interruption behavior." VERIFIED (changelog page, extraction; latest entry Nov 19, 2026, page undated).
- The session.update page redirected to the realtime reference (301). The session.update page itself was not read directly; its turn_detection content comes from the client events reference.

### Inferences
- silence_duration_ms (500 ms default) governs when a server_vad turn ends. It is not used by semantic_vad, so the end-of-turn decision there depends on the model's reading of the words plus eagerness. Inferred from the reference's mode-scoping (VERIFIED) and the VAD guide's description of semantic_vad. UNVERIFIED that semantic_vad has no equivalent fixed timer.
- The default config (server_vad, threshold 0.5, 300 ms prefix, 500 ms silence, interrupt and create on) implies end-of-turn about 500 ms after the last detected speech. Inferred from the stated defaults; no latency measurement was found.

### Gaps
- No minimum speech duration for barge-in is stated on any OpenAI page read. Not found.
- How threshold, prefix_padding_ms and silence_duration_ms behave for ChatGPT voice (the consumer product) is not documented in the pages read.
- The eagerness "medium" behaviour is not described separately from "auto".

## Key question 2: backchannels while the user speaks

### Takeaway
No OpenAI source read documents backchannel audio ("mm-hmm") during user speech. The ChatGPT help article says Live can listen while speaking, and that interruptions can happen. It does not describe a backchannel behaviour.

### Cited Findings
- "Live can listen and speak at the same time" and "so you can interrupt or continue speaking while ChatGPT is responding." VERIFIED. Source: [OpenAI Help Center, ChatGPT voice](https://help.openai.com/en/articles/8400625-voice-mode-faq), page shows "Updated: 4 days ago" (relative, no absolute date), fetched 2026-12-07.
- "It may respond when people are speaking to one another instead of to ChatGPT." VERIFIED (same page). Also "Long pauses, background speech, or other sounds may still cause Live to respond." VERIFIED.
- Backchannels or "mm-hmm" sounds: not addressed in the help page. VERIFIED absence (extraction).
- Changelog, GPT-Live: "to pause inference during inactivity and resume when someone speaks." (Standby mode, Nov 19, 2026.) VERIFIED. This describes pausing, not backchannel output.
- Changelog, Oct 15, 2026: "Your app can act while your user is speaking." VERIFIED (changelog extraction, title only is shown for the entry, so treat the wording as the changelog's own headline).
- Realtime conversations guide and VAD guide: no mention of backchannels. VERIFIED absence (extraction).
- Product naming: the help page now refers to "Live" and the changelog to "GPT-Live". I did not verify that this is the same product as "Advanced Voice". Gap.

### Inferences
- The "listen while speaking" claim in the help page is a product statement. It does not establish whether the model emits filler audio. Documented vs product claim: only the help-page wording is documented; any backchannel behaviour would be inferred.

### Gaps
- No documented backchannel output. The only evidence is absence.
- Whether "Live can listen and speak at the same time" means full-duplex model output on the user's turn is not stated.

## Key question 3: interruption, minimum duration, echo

### Takeaway
With VAD on, the Realtime API cancels the in-progress response on detected user speech and starts a new turn. The client should truncate the played audio. No minimum interruption duration is documented, and echo cancellation is not discussed.

### Cited Findings
- "Realtime API handles interruptions when VAD is enabled." It detects user speech, cancels the ongoing response and starts a new one. VERIFIED. Source: [OpenAI Realtime conversations guide](https://developers.openai.com/api/docs/guides/realtime-conversations), no date shown, fetched 2026-12-07.
- On interruption the server sends response.done with status "cancelled". The client should not wait for this before stopping playback or sending truncation. VERIFIED (conversations guide).
- WebRTC and SIP: the server tracks the audio buffer and truncates unplayed audio on interruption automatically. VERIFIED (conversations guide).
- WebSocket: on input_audio_buffer.speech_started the client stops playback, discards queued audio, records ms heard, and sends conversation.item.truncate with item_id, content_index and audio_end_ms. VERIFIED (conversations guide).
- Truncation caveat: the model "doesn't have enough information to precisely align transcript and audio." VERIFIED (conversations guide).
- Push-to-talk: the page says the approach "feels snappy because we're not waiting for a VAD timeout." VERIFIED (conversations guide).
- ChatGPT voice: "interruptions can still happen" and background noise, network conditions and microphone settings "can affect what it hears." VERIFIED (help page).
- ChatGPT voice: "ChatGPT should follow the latest part of the conversation." VERIFIED (help page).
- Echo: the conversations guide does not discuss echo, AEC or feedback. The WebRTC example uses getUserMedia({ audio: true }) with no echo settings. VERIFIED absence (extraction). The ChatGPT help page does not address echo. VERIFIED absence.
- Changelog, Jul 6, 2026: GPT-Realtime-2.1 "improved alphanumeric recognition, silence and noise handling, and interruption behavior." VERIFIED (changelog extraction). Specifics not given.
- Help page on silence: "Wait until I ask you to respond." is given as an example prompt for pausing Live. VERIFIED (help page). This is a user instruction example, not a documented feature.

### Inferences
- Interruption is triggered by VAD speech-start events (input_audio_buffer.speech_started). The threshold and padding parameters from question 1 therefore control when barge-in is detected. Inferred from the truncation flow and the parameter descriptions; no page states this link explicitly.
- Because echo is not addressed, any echo-induced false barge-in would depend on the client audio path (WebRTC browser AEC is not documented by OpenAI). UNVERIFIED.

### Gaps
- Minimum speech duration before a barge-in is triggered: not documented.
- Echo cancellation: not documented by OpenAI in the pages read.
- Whether the server treats a short user utterance during model speech differently from a long one: not documented.

## Key question 4: published latency

### Takeaway
OpenAI has published no millisecond latency figure for the Realtime API or ChatGPT voice in the pages read. The gpt-realtime launch post uses qualitative wording only. Third-party figures exist but are for other models and were not opened.

### Cited Findings
- gpt-realtime launch (Aug 28, 2025): "This reduces latency, preserves nuance in speech," (single-model design vs chained STT/TTS). VERIFIED. Source: [Introducing gpt-realtime](https://openai.com/index/introducing-gpt-realtime/), publication date shown as August 28, 2025, fetched 2026-12-07. No figure given.
- Realtime guide: "that need barge-in, low first-audio latency, natural turn taking," The guide gives no latency figures. VERIFIED (qualitative only). Source: [OpenAI Realtime guide](https://developers.openai.com/api/docs/guides/realtime), no date shown, fetched 2026-12-07.
- SNIPPET only (not opened): The Batch / DeepLearning.AI reports GPT-Realtime-2 time to first audio of 1.12 s at minimal reasoning and 2.33 s at high reasoning. Source (search result): [The Batch, OpenAI challenges speech-to-speech leaders](https://www.deeplearning.ai/the-batch/openai-challenges-speech-to-speech-leaders). Date not confirmed. Treat as a lead only.
- SNIPPET only (not opened): Agora blog, "OpenAI didn't publish GPT-Live's latency so we measured it." Source (search result): [Agora blog](https://prod.agora.io/en/blog/openai-didnt-publish-gpt-lives-latency-so-we-measured-it). Third-party measurement, date unknown. The title itself confirms OpenAI had not published GPT-Live latency at the time of writing.
- Changelog, Jul 28, 2026: "GPT-Live-Transcribe for low-latency streaming transcription." VERIFIED (changelog). Qualitative.

### Inferences
- No official first-audio or end-of-turn-to-response figure exists in the OpenAI pages read. Any such number should be sourced from a controlled test or an official OpenAI post not yet found.

### Gaps
- Official time to first audio: none found for gpt-realtime, GPT-Realtime-2.x or GPT-Live.
- End-of-turn-to-response latency: none found. The 500 ms silence default is a configuration parameter, not a measured latency.

## Key question 5: OpenAI repair behaviour

### Takeaway
No OpenAI page read documents a clarification or repair behaviour (for example, asking the user to repeat). This is a gap.

### Gaps
- No documented repair or clarification behaviour in the realtime guides, VAD guide, reference, help page or changelog read.
- The help page's "ChatGPT should follow the latest part of the conversation" is a general statement, not a repair rule.

## Key question 6: Google Gemini Live (native audio, proactive audio, affective dialog, barge-in, VAD)

Source notes: Google's current docs redirected to aistudio.google.com and docs.cloud.google.com. The pages read were the Live API capabilities page (aistudio), the Live API reference (aistudio), and the Vertex configure-language-voice page. No page showed a date. The Live API is described as "in preview" on the reference page (VERIFIED, extraction).

### Takeaway
Gemini Live's VAD is on by default with automatic activity detection. Barge-in is documented: detected speech cancels and discards generation. Two defaults conflict between Google pages (silence duration, sensitivity). Proactive audio and affective dialog availability varies by model. No official backchannel or echo statement was found.

### Cited Findings
- Automatic VAD is on by default; parameters: disabled, start_of_speech_sensitivity, end_of_speech_sensitivity, prefix_padding_ms, silence_duration_ms. VERIFIED. Source: [Gemini Live API capabilities](https://aistudio.google.com/docs/live-api/capabilities), no date shown, fetched 2026-12-07.
- AutomaticActivityDetection.disabled: "If enabled (the default), detected voice and text input count as activity." VERIFIED. Source: [Gemini Live API reference](https://aistudio.google.com/api-reference/live), no date shown, fetched 2026-12-07.
- silence_duration_ms, capabilities page: "The server's internal default is approximately 800ms." VERIFIED (extraction). Recommended range 500-800 ms; lower values may split utterances; higher values add latency. VERIFIED (capabilities page). CONFLICT: the API reference gives no default for silenceDurationMs ("The required duration of detected non-speech..."). Record both; do not pick one.
- startOfSpeechSensitivity: default START_SENSITIVITY_HIGH per API reference ("Determines how likely speech is to be detected."). VERIFIED. CONFLICT: the capabilities page sample uses START_SENSITIVITY_LOW and the Vertex sample uses "low" with no default comment. The API reference's default of HIGH is the stronger source. Also a SNIPPET forum report says the default VAD setting missed a phantom utterance that high start-sensitivity caught.
- endOfSpeechSensitivity: default END_SENSITIVITY_HIGH per API reference ("Determines how likely detected speech is ended."). VERIFIED. Same sample conflict as above.
- prefixPaddingMs: "The required duration of detected speech before start-of-speech is committed." No default stated. VERIFIED. Capabilities sample uses 20. A SNIPPET forum thread reports conflicting definitions of prefixPaddingMs in the documentation.
- activityHandling: ACTIVITY_HANDLING_UNSPECIFIED: default is START_OF_ACTIVITY_INTERRUPTS. START_OF_ACTIVITY_INTERRUPTS: "If true, start of activity will interrupt the model's response." NO_INTERRUPTION: "The model's response will not be interrupted." VERIFIED. Source: Live API reference (aistudio). The capabilities page does not name these values (so memory-based recall in one earlier search was correct on the enum names but the default was not on the pages read until now).
- Barge-in: "When VAD detects an interruption, generation is cancelled and discarded." Pending function calls are also discarded. The server sends an interrupted signal and the client should stop and clear playback. VERIFIED. Sources: [Gemini Live API capabilities](https://aistudio.google.com/docs/live-api/capabilities); [Vertex AI configure language and voice](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/live-api/configure-language-voice), no date shown, fetched 2026-12-07.
- Barge-in general: "Users can interrupt the model at any time for responsive interactions." VERIFIED. Source: [Vertex Live API overview](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/live-api), no date shown.
- Manual VAD: setting disabled to true makes the client send activityStart and activityEnd, with no audioStreamEnd. The page recommends at least 500 ms end-of-speech silence for client-side VAD. VERIFIED (capabilities page).
- Hybrid VAD: server VAD stays on; the client sends audio_stream_end when its own VAD detects end of speech. VERIFIED (capabilities page).
- Turn coverage: default is model-dependent. TURN_INCLUDES_ONLY_ACTIVITY is the default on Gemini 2.5 Flash Live Preview. TURN_INCLUDES_AUDIO_ACTIVITY_AND_ALL_VIDEO is the default on Gemini 3.1 and later. Other values: TURN_INCLUDES_ALL_INPUT ("Includes all realtime input since the last turn, including inactivity."). VERIFIED (capabilities page and reference, extraction).
- Proactive audio: "Lets you control when the model responds and in what contexts." VERIFIED. Source: [Vertex Live API overview](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/live-api). Field description: "If enabled, the model can reject responding to the last prompt." VERIFIED (Live API reference).
- Proactive audio by model (capabilities page, extraction): always on for "Gemini 4 Live", "Gemini 3.8 Live" and "Gemini 3.8 Live Extended Thinking" (setting proactive_audio false returns an error). Configurable on "Gemini 2.5 Flash Live Preview". Not supported on "Gemini 3.1 Flash Live Preview". VERIFIED (extraction). Model names are as the page lists them; not independently checked.
- Proactive video: Gemini 4 Live only, off by default, requires proactive audio and a turn coverage of TURN_INCLUDES_AUDIO_ACTIVITY_AND_ALL_VIDEO or TURN_INCLUDES_ALL_INPUT. VERIFIED (capabilities page).
- Affective dialog: removed on Gemini 4 Live, 3.8 Live and 3.8 Live Extended Thinking. Supported only on Gemini 2.5 Flash Live Preview via enable_affective_dialog true. Not on Gemini 3.1 Flash Live Preview. VERIFIED (capabilities page, extraction). The Live API reference page does not list affectiveDialog (VERIFIED absence).
- Latency: "Gemini Live API enables low-latency, real-time voice and video interactions." Qualitative only; no figures. VERIFIED (Vertex overview, extraction).
- Backchannel: Vertex proactive-audio page (SNIPPET, not opened): proactive audio "makes it easier for Gemini to appropriately back-channel," so filler sounds are "less likely to be treated as real interruptions." Source (search result): [Vertex Using Proactive Audio](https://cloud.google.com/vertex-ai/generative-ai/docs/live-api/proactive-audio), date unknown. Treat as a lead; not opened.
- Backchannel, forum (SNIPPET, user-reported): a feature request says a user's "uh-huh" can halt the model mid-response, and asks for full-duplex output. Source (search result): [Google AI developer forum feature proposal](https://discuss.ai.google.dev/t/feature-proposal-full-duplex-audio-continuous-conversational-flow-for-gemini-live-antigravity/198232), undated. The same thread reports a Google staff reply that backchannel awareness and configurable interruption sensitivity have gone to engineering. Not opened; not official.

### Inferences
- Gemini Live's barge-in is driven by the same VAD start-of-speech event as OpenAI's, with activityHandling choosing whether start-of-speech interrupts. Inferred from the two-value enum; the mechanism is not stated in those words.
- Because the server default silence duration is either about 800 ms (capabilities page) or unstated (reference), end-of-turn timing cannot be fixed from the docs alone. Test with the configured value.

### Gaps
- Official default for silenceDurationMs: conflicting (800 ms vs unstated).
- Official default for startOfSpeechSensitivity: HIGH (reference) vs LOW in sample code (capabilities). Unresolved.
- Echo or acoustic echo cancellation: not mentioned on any Google page read (VERIFIED absence).
- Official backchannel output: none found. Only proactive audio's framing (SNIPPET) and user reports (SNIPPET).
- Latency figures: none published.
- Repair or clarification behaviour: none found.

## Key question 7: Other repair behaviour and clarification

- Neither vendor's pages read documents an explicit "ask for clarification" behaviour. Treat as a gap for both.

## Summary of grades

- OpenAI VAD defaults (500 ms, 300 ms, 0.5, auto/medium, server_vad default, interrupt and create default true): VERIFIED via WebFetch extraction of the reference; the VAD guide itself states none of the numeric defaults except server_vad mode and eagerness.
- OpenAI interruption and truncation flow: VERIFIED.
- OpenAI echo, backchannel, repair, minimum barge-in duration, latency figures: not documented in pages read (gaps).
- Google VAD and activity handling defaults: VERIFIED with conflicts flagged above.
- Google backchannel, prefix padding conflict, Vertex proactive audio framing: SNIPPET only.
- Third-party latency figures: SNIPPET only.

## Sources and dates

- [OpenAI Realtime VAD guide](https://developers.openai.com/api/docs/guides/realtime-vad): no date shown, fetched 2026-12-07.
- [OpenAI Realtime conversations guide](https://developers.openai.com/api/docs/guides/realtime-conversations): no date shown, fetched 2026-12-07.
- [OpenAI Realtime guide](https://developers.openai.com/api/docs/guides/realtime): no date shown, fetched 2026-12-07.
- [OpenAI Realtime client events reference](https://developers.openai.com/api/reference/resources/realtime/client-events): no date shown, fetched 2026-12-07.
- [OpenAI Realtime reference](https://developers.openai.com/api/reference/resources/realtime): no date shown, fetched 2026-12-07 (slice 100k-200k of about 1.04M characters).
- [OpenAI changelog](https://developers.openai.com/api/docs/changelog): latest entry Nov 19, 2026; page undated; fetched 2026-12-07.
- [Introducing gpt-realtime](https://openai.com/index/introducing-gpt-realtime/): August 28, 2025.
- [OpenAI Help Center, ChatGPT voice](https://help.openai.com/en/articles/8400625-voice-mode-faq): "Updated: 4 days ago" (no absolute date); fetched 2026-12-07.
- [Gemini Live API capabilities](https://aistudio.google.com/docs/live-api/capabilities): no date shown; fetched 2026-12-07 (redirected from ai.google.dev).
- [Gemini Live API reference](https://aistudio.google.com/api-reference/live): no date shown; fetched 2026-12-07 (redirected from ai.google.dev).
- [Vertex AI configure language and voice](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/live-api/configure-language-voice): no date shown; fetched 2026-12-07.
- [Vertex AI Live API overview](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/live-api): no date shown; fetched 2026-12-07. Its native-audio sub-page (ai.google.dev/aistudio native-audio) returned 404 on the aistudio host and was not read.
- SNIPPET only: [The Batch](https://www.deeplearning.ai/the-batch/openai-challenges-speech-to-speech-leaders); [Agora blog](https://prod.agora.io/en/blog/openai-didnt-publish-gpt-lives-latency-so-we-measured-it); [Vertex Using Proactive Audio](https://cloud.google.com/vertex-ai/generative-ai/docs/live-api/proactive-audio); [Google AI forum feature proposal](https://discuss.ai.google.dev/t/feature-proposal-full-duplex-audio-continuous-conversational-flow-for-gemini-live-antigravity/198232).

## Open items for a follow-up pass

1. Fetch the raw OpenAI session.update page (or the realtime reference turn_detection section) directly to confirm the create_response and interrupt_response defaults without extraction.
2. Resolve the Google silence_duration_ms default (800 ms vs unstated) and the sensitivity default (HIGH vs LOW) against the Gemini Live API reference, and the Vertex "configure-language-voice" page's current version.
3. Open the Vertex proactive-audio page to verify the back-channel wording.
4. Open the OpenAI GPT-Live entries of Oct 15 and Nov 19, 2026 in the changelog, and confirm whether GPT-Live is the product behind ChatGPT "Advanced Voice". The help page calls it "Live".
5. Look for an official OpenAI or Google statement on echo cancellation and minimum barge-in duration. None found so far.
