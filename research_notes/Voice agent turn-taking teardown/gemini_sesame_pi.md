# Turn-taking teardown: Gemini Live, Sesame, Pi

Research date: 2026-12-07. Public sources, plus one free-tier live probe of Gemini Live later the same day (see the Live probe section). No paid calls.

Grades: VERIFIED = page fetched with WebFetch this session (text is a model-processed extraction, not raw HTML). SNIPPET-ONLY = search-result text, page not opened. UNVERIFIED = memory or inference with no source.

Tool budget: about 20 calls, over the 15-call guideline. Parallel web calls were rejected by the auto-mode classifier and reissued one at a time. Two planned fetches (Vertex proactive-audio page, Gemini overview page) were not re-fetched this session.

Probe status: a live probe ran on 2026-12-07 after the owner approved the free tier only. The key is read from the project `.env` by `scripts/probes/gemini-live-turn-probe.mjs` and is never printed or written. Results: `docs/quality/probes/gemini-live-turn-probe.json`.

## Gemini Live (Google)

### Takeaway
Gemini Live turn-taking is a server-side voice activity detector (VAD) with four tunable fields, plus an `activityHandling` switch that decides whether user speech cancels the model's output. Published numbers are sparse. The only silence figure is a recommended range of 500–800 ms, with the server default about 800 ms per the capabilities page. No first-audio latency and no backchannel output behaviour is published. Proactive audio (the model may decline to respond) is the closest documented mechanism to ignoring non-turn input.

### Cited Findings

Automatic activity detection (AAD) fields. Sources: [Gemini Live API capabilities guide](https://aistudio.google.com/docs/live-api/capabilities) (ai.google.dev redirects here; no date shown; fetched 2026-12-07) and [Gemini Live API reference](https://aistudio.google.com/api-reference/live) (no date; page says "The Live API is in preview"; fetched 2026-12-07).
- Field path is `realtimeInputConfig.automaticActivityDetection`. Fields are `disabled`, `startOfSpeechSensitivity`, `endOfSpeechSensitivity`, `prefixPaddingMs`, `silenceDurationMs`. VERIFIED (both pages).
- `disabled`: the reference says AAD is on by default. The field is named `disabled`, so the default is "not disabled". VERIFIED (reference).
- `startOfSpeechSensitivity` and `endOfSpeechSensitivity`: the reference states START_SENSITIVITY_HIGH and END_SENSITIVITY_HIGH as the values for the UNSPECIFIED case, which is the stated default. The capabilities page states no default for either; its samples use LOW. So the HIGH default rests on the reference alone. VERIFIED (reference); capabilities page has no default (VERIFIED absence).
- `prefixPaddingMs`: reference gives no default. Description: the required duration of detected speech before start-of-speech is committed. Capabilities page says a value of 0 can clip word beginnings; the sample uses 20. VERIFIED (both).
- `silenceDurationMs`: capabilities page says the server's internal default is "approximately 800ms", recommends 500–800 ms, says 2000 ms or more adds perceived latency, and says 100–200 ms splits utterances and hurts transcription and response quality. The sample uses 100, which the page itself calls too low. The reference gives no default. VERIFIED (both). The forum "max 2000 ms" and DeepWiki "500–10000 ms" claims from the existing note are not in the official text: the page gives a recommendation, not a hard range. The official limit remains unconfirmed.
- Hybrid VAD: keep server VAD on and send `audio_stream_end` when client-side VAD sees end of speech. Server VAD is the fallback. An aggressive client threshold can clip speech. VERIFIED (capabilities).
- Manual VAD: set `disabled` to true, then the client sends `activityStart` and `activityEnd`. The page recommends at least 500 ms end-of-speech silence for client-side VAD. Manual VAD has no pre-speech buffer and no silence tolerance. VERIFIED (capabilities).
- If audio pauses for more than one second, send `audioStreamEnd` to flush cached audio (automatic VAD). VERIFIED (capabilities).

Barge-in. Sources: capabilities page (above) and reference (above).
- `activityHandling` default is START_OF_ACTIVITY_INTERRUPTS. The alternative is NO_INTERRUPTION ("The model's response will not be interrupted"). VERIFIED (reference).
- When VAD detects user speech over the model, generation is cancelled and discarded. Pending function calls are discarded and their IDs are listed in the interruption message. Only content already delivered to the client stays in session history. VERIFIED (capabilities).
- The server sends an interrupted message. The client should stop playback and clear its audio queue when it arrives. VERIFIED (capabilities).
- No minimum interruption duration, no word-count rule and no echo-cancellation statement appears on either page. VERIFIED absence (capabilities, reference).

Turn coverage (`turnCoverage`). Model-dependent default. Gemini 2.5 Flash Live Preview: TURN_INCLUDES_ONLY_ACTIVITY. Gemini 3.1 and later: TURN_INCLUDES_AUDIO_ACTIVITY_AND_ALL_VIDEO. VERIFIED (capabilities, reference).

Proactive audio. Field is `proactivity` (BidiGenerateContentSetup) with `proactiveAudio` (ProactivityConfig). Reference: when enabled, the model can decline to respond to the last prompt. Capabilities page: Gemini "can decline to respond when content isn't relevant". VERIFIED (both).
- Always on, cannot be set to false (an error is returned): Gemini 4 Live, Gemini 3.8 Live, Gemini 3.8 Live Extended Thinking. VERIFIED (capabilities).
- Configurable: Gemini 2.5 Flash Live. Not supported: Gemini 3.1 Flash Live Preview. VERIFIED (capabilities).
- Proactive video (Gemini 4 Live only) is off by default, needs proactive audio, and speaks when the scene changes and visual help is useful. VERIFIED (capabilities).
- Model names are as the page lists them; not independently checked.

Affective dialog. Supported only on Gemini 2.5 Flash Live (adapts style to expression and tone). Removed from Gemini 4 Live and 3.8 Live; not supported on 3.1 Flash Live Preview. VERIFIED (capabilities). The reference extraction did not list an affective-dialog field; treat as consistent with the existing note, not a full absence check.

Latency. The capabilities page gives qualitative guidance only (see the silence figures above). No time-to-first-audio or end-of-turn-to-response figure is published. VERIFIED absence (capabilities). The existing note's Vertex overview says "low-latency" with no figure; not re-fetched this session.

Backchannels. Capabilities page: "Backchannel behaviour is not addressed on this page." VERIFIED absence.
- Vertex proactive-audio page (per existing note, SNIPPET-ONLY, not re-opened): says proactive audio makes it easier for Gemini to back-channel, so filler sounds are less likely to count as interruptions. Treat as an official framing to check, not as verified behaviour.
- Google AI developer forum feature proposal (SNIPPET-ONLY, undated, not official): a user says "uh-huh" can halt the model mid-response and asks for full-duplex output. The thread reports a staff reply saying backchannel awareness and configurable interruption sensitivity went to engineering. Unofficial and unverified.

Hesitation. Set by `silenceDurationMs` (above). Under the recommended range, a pause longer than the silence duration ends the turn. There is no separate hesitation or thinking-pause mechanism in the pages read. Proactive audio's "decline to respond" is the nearest documented tolerance mechanism. VERIFIED (capabilities).

Repair. No repair or clarification behaviour is documented on either page. VERIFIED absence. Gap.

### Inferences
- Barge-in and end-of-turn both come from the same VAD event stream. `activityHandling` decides whether that event cancels output. Inferred from the enum names and the capabilities description; not stated in those words.
- The silence default of about 800 ms means a server-side turn ends at least about 800 ms after speech stops, unless the value is overridden. Inferred from the stated default; no measurement in the sources.
- Because sensitivity defaults are stated only in the reference, and silence defaults only on the capabilities page, the two pages should be read together. Neither page alone gives a complete default set.

### Gaps
- Official hard range for `silenceDurationMs`: not found.
- Official default for `startOfSpeechSensitivity` and `endOfSpeechSensitivity`: reference only, not on the capabilities page.
- Backchannel output: no official statement beyond the proactive-audio framing (SNIPPET-ONLY).
- First-audio latency: none published.
- Echo cancellation and minimum barge-in duration: not stated.
- Repair: not stated.

### Check against existing notes (Gemini)
Existing notes: `commercial_realtime_apis.md` (Gemini section) and `Natural voice conversation agents/turn_taking_barge_in.md` (section 1, point on Gemini).
- CONFIRMED: AAD field list; `disabled` default (on); `prefixPaddingMs` has no default and the sample is 20; `activityHandling` default START_OF_ACTIVITY_INTERRUPTS; `turnCoverage` is model-dependent; proactive audio model table; affective dialog removal; the "approximately 800 ms" capabilities statement.
- STILL CONFLICTING: `silenceDurationMs` default (capabilities gives about 800 ms; reference gives none). Still unresolved.
- CORRECTED: the existing note calls the sensitivity default a conflict between HIGH (reference) and LOW (sample). The capabilities page states no default at all, and LOW is only its sample value. So HIGH is a reference-only default, not a contested one.
- CORRECTED: `turn_taking_barge_in.md` cites an ai.google.dev live-guide page and reports a "max 2000 ms" silence limit and a "500–10000 ms" range (both from snippets). The official capabilities page gives 500–800 ms as the recommended range, and says 2000 ms or more adds latency. It gives no maximum. Those range claims should be dropped or marked as unconfirmed.
- NOT CONFIRMED (not re-opened): the Vertex proactive-audio backchannel wording and the forum thread.

## Sesame (CSM and the Maya/Miles demo)

### Takeaway
Sesame's published work covers voice generation, not turn-taking. The February 2025 post names turn-taking, pauses, pacing and interruptions as things CSM does not model, and treats fully duplex models as future work. The open CSM repository is a generation-only model with no VAD, end-of-turn, streaming, barge-in or server code. Sesame has published no latency figure and no turn-taking parameters. Behaviour of the Maya/Miles demo (breaths, disfluencies, interruptible) comes from reviews only, and the demo's turn logic is unknown.

### Cited Findings

Sesame research post, "Crossing the uncanny valley of conversational voice", dated 27 February 2025. Fetched from [sesame.com/research](https://sesame.com/research) on 2026-12-07.
- CSM models speech content but not conversation structure. Turn-taking, pauses and pacing are named as unmodelled. VERIFIED.
- Interruptions and pauses appear as design goals on the product page, not as implemented features in the post. Fully duplex models are presented as future work. VERIFIED.
- The post gives no latency figures and no method for end-of-turn detection. VERIFIED absence.
- No backchannel or filler-during-user-speech mechanism is described. VERIFIED absence.
- No repair or misunderstanding handling is described. VERIFIED absence.

Sesame technical post, "Conversational speech generation". Dated 27 February 2025. Fetched from [sesame.com/research/crossing_the_uncanny_valley_of_voice](https://sesame.com/research/crossing_the_uncanny_valley_of_voice) on 2026-12-07.
- Architecture: a Llama-based multimodal backbone predicts the first (semantic) RVQ codebook from interleaved text and audio. A much smaller audio decoder predicts the remaining codebooks. Audio tokens use Mimi at 12.5 Hz. VERIFIED.
- The "end-of-turn symbol" in the post ends audio generation for one utterance. It is not a user end-of-turn detector. VERIFIED (read in context).
- Latency: no measured time-to-first-audio is given. The post says delay-pattern RVQ designs need N backbone steps before the first audio chunk, which is a problem for real time. The small decoder is intended for low latency, without a figure. VERIFIED absence of numbers.
- Conversation history: prior interleaved text and audio condition prosody. In a 90-second-context listening test, listeners still preferred human recordings. VERIFIED.
- Future work includes fully duplex models and over 20 languages. Code was to be open-sourced under Apache 2.0. VERIFIED.

Open repository, [SesameAILabs/csm](https://github.com/SesameAILabs/csm). Fetched on 2026-12-07.
- Licence: Apache-2.0. VERIFIED. This settles the disagreement recorded in the existing architectures note.
- Scope: generation model only. The README says CSM "cannot generate text". The files are `generator.py`, `models.py`, `run_csm.py`, `watermarking.py`, setup and licence files. No VAD, turn, end-of-turn, streaming, interruption or server code appears. `run_csm.py` generates a scripted two-speaker conversation. VERIFIED.
- Base model not fine-tuned on any specific voice. The interactive demo uses a fine-tuned variant that is not in this repository. VERIFIED.
- Dates: CSM-1B released 2025-03-13; native Hugging Face Transformers support from 4.52.1 (2025-05-20). VERIFIED.
- Hugging Face access is gated and requires Llama 3.2 1B access. SNIPPET-ONLY (search result for the model card).

Maya/Miles demo behaviour. Sources are search-result snippets from hands-on reviews; pages not opened. SNIPPET-ONLY.
- Reviewers describe breaths, disfluencies and filler words; the voice can be interrupted while speaking; it sometimes changes its mind mid-sentence. One reviewer found the hesitations realistic and another found them measured.
- One reviewer saw no perceptible latency in a roleplay test. Another saw some latency at times.
- Reviews and Sesame's own materials are promotional or anecdotal. No controlled latency or interruption measurement was found.
- Filler words and breaths here are generation style inside Maya's own speech. They are not backchannels while the user speaks, and the sources do not say the demo emits backchannels.

### Inferences
- The open CSM is the speech generator only. Any production turn logic would sit in a separate layer that Sesame has not published. This is inferred from the repo scope and the post, not from a Sesame statement about the demo.
- Any claim about how the demo handles end-of-turn, barge-in or backchannels is UNVERIFIED.

### Gaps
- Demo turn-taking stack (endpointing, barge-in, backchannels): UNVERIFIED. The demo's fine-tuned model is not open.
- Any Sesame latency figure: none published in the pages read.
- Repair: none described.
- Pages behind the demo reviews were not opened.

### Check against existing notes (Sesame)
- CORRECTED: `architectures_latency.md` says the CSM licence is disputed (Apache 2.0 versus a plan). The repo README (VERIFIED) states Apache-2.0.
- CONFIRMED: the open model is not Maya's demo model; the CSM-1B release date (March 2025); the model is a base model, not fine-tuned on a voice.
- CONFIRMED: no published latency figure for CSM or Maya (existing note gap).
- `turn_taking_barge_in.md` says Sesame was "not searched". It is now. Result: no published turn-taking mechanism.

## Pi (Inflection, pi.ai)

### Takeaway
Pi's public documentation covers how to start voice mode and microphone permissions. It says nothing about turn-taking, pausing, interruption, end-of-speech detection, backchannels, latency or repair. The launch article (2023) describes voice as back-and-forth conversation but names no mechanism. Any turn-taking claim for Pi is UNVERIFIED.

### Cited Findings

Pi Help Center, [How do I use voice to talk with Pi?](https://help.pi.ai/en/articles/13171336-how-do-i-use-voice-to-talk-with-pi). Page says "Updated this week"; no absolute date. Fetched 2026-12-07.
- Mobile voice: a call button in the app (Android and iOS). Microphone permission is needed at app and phone level. A Bluetooth headset must be selected if used. VERIFIED.
- Pi speaks responses on mobile. VERIFIED.
- Web: the page says there is no call or microphone button in the web chat view checked. A "Speak Aloud" control plays responses. The page does not say whether the web version accepts voice input. VERIFIED.
- Voice choice (web settings): Pi 1 to Pi 8. VERIFIED.
- Absent from the page: pausing, interruption or talking over Pi, turn-taking, end-of-speech detection. VERIFIED absence.
- Background noise: the search snippet says background noise or Do Not Disturb can affect voice input. The fetched page text contained no background-noise statement. This is an unresolved snippet-versus-fetch difference. Treat as UNVERIFIED.

Maginative, "You Can Now Have Voice Conversations with Pi Like You Would a Friend", dated 8 July 2023 (Chris McKay). Fetched 2026-12-07.
- Describes two-way voice chat, "like a phone call". Six voice options at launch, including two British English accents. VERIFIED.
- No mention of pauses, interruptions, turn-taking, response speed, latency, backchannels or filler. VERIFIED absence.
- Names Inflection-1 as Pi's model. It does not say Inflection-1 handles the voice pipeline. The voice speech stack (STT and TTS) is not named. VERIFIED absence; UNVERIFIED that Inflection-1 is the voice model.
- Voice counts: 6 at launch (2023 article), 8 in the current help page (web voice settings). This is consistent with later expansion. Not a conflict in the sources.

"Say, Pi" is a separate third-party app that adds voice input using Whisper. It is not Inflection's product. SNIPPET-ONLY (App Store listing text).

### Inferences
- With no public mechanism, Pi's turn-taking is UNVERIFIED. Any statement about its VAD, end-of-turn timing or barge-in would be memory or guesswork.

### Gaps
- Every turn-taking topic in the question list: no public source found.
- Inflection's current company and product status were not searched and are not stated here.
- Pi's speech-to-text and text-to-speech vendors: not named in sources read.

### Check against existing notes (Pi)
Not covered in the existing notes. This is new material.

## Cross-product comparison

| Topic | Gemini Live | Sesame (CSM, Maya/Miles) | Pi |
|---|---|---|---|
| End-of-turn parameters | `silenceDurationMs` (server default about 800 ms; recommended 500–800), `prefixPaddingMs`, start/end sensitivity. VERIFIED. | None published. CSM does not model turns. Demo logic UNVERIFIED. | None published. |
| Barge-in | `activityHandling` default START_OF_ACTIVITY_INTERRUPTS; output cancelled and discarded; client must stop and clear playback. VERIFIED. | Demo reportedly interruptible (SNIPPET-ONLY). Open repo has no barge-in code. | Not documented. |
| Backchannels while user speaks | Not addressed by official page. Proactive-audio framing SNIPPET-ONLY. Forum user report SNIPPET-ONLY. | No backchannel in the post. Filler words are in the demo speech only (SNIPPET-ONLY). | Not documented. |
| Hesitation tolerance | Set by silence duration and sensitivity; 2000 ms or more adds latency; 100–200 ms splits utterances. VERIFIED. | None published. | None published. |
| Repair after misunderstanding | Not documented. | Not described. | Not documented. |
| Published first-audio latency | None. VERIFIED absence. | None. Architecture argument only (VERIFIED). Reviews SNIPPET-ONLY. | None. |

## Sources and dates

- [Gemini Live API capabilities guide](https://aistudio.google.com/docs/live-api/capabilities): no date shown; fetched 2026-12-07; redirected from ai.google.dev.
- [Gemini Live API reference](https://aistudio.google.com/api-reference/live): no date; "in preview"; fetched 2026-12-07.
- [Sesame research index](https://sesame.com/research): post dated 27 February 2025; fetched 2026-12-07.
- [Sesame technical post](https://sesame.com/research/crossing_the_uncanny_valley_of_voice): 27 February 2025; fetched 2026-12-07.
- [SesameAILabs/csm](https://github.com/SesameAILabs/csm): release notes 2025-03-13 and 2025-05-20; fetched 2026-12-07.
- [Pi Help Center, voice](https://help.pi.ai/en/articles/13171336-how-do-i-use-voice-to-talk-with-pi): "Updated this week"; undated; fetched 2026-12-07.
- [Maginative, Pi voice launch](https://www.maginative.com/article/pi-now-lets-you-talk-back-and-forth-with-ai-like-you-would-with-a-friend): 8 July 2023; fetched 2026-12-07.
- SNIPPET-ONLY, not opened: [Vertex proactive audio](https://cloud.google.com/vertex-ai/generative-ai/docs/live-api/proactive-audio); [Google AI forum feature proposal](https://discuss.ai.google.dev/t/feature-proposal-full-duplex-audio-continuous-conversational-flow-for-gemini-live-antigravity/198232); [TechRadar Sesame review](https://www.techradar.com/computing/artificial-intelligence/i-tried-the-most-realistic-ai-voice-companion-ever-created-if-chatgpt-or-gemini-ever-gets-this-good-reality-is-in-trouble); [PCWorld Sesame review](https://www.pcworld.com/article/3151873/sesame-ai-voice-app-is-the-best-ive-tested-thats-what-worries-me.html); [Hugging Face CSM-1B model card](https://huggingface.co/sesame/csm-1b).

## Live probe (2026-12-07)

Setup: model `models/gemini-3.1-flash-live-preview`; automatic activity detection with the server default, then `silenceDurationMs` of 500, 800 and 2000 ms; five runs per condition. Speech is synthetic (macOS `say`), so no person's voice was sent. The clip is streamed in real time and the timer starts when the clip ends. The reported latency is the time from the end of speech to the first model audio chunk, so it includes server end-of-speech wait plus generation.

| Condition | Median ms | Range ms | Errors |
| --- | --- | --- | --- |
| Server default | 1344 | 1230 to 1404 | 0 |
| silenceDurationMs 500 | 1153 | 1077 to 1271 | 0 |
| silenceDurationMs 800 | 1164 | 1143 to 1249 | 0 |
| silenceDurationMs 2000 | 2394 | 2379 to 2446 | 0 |

Reading: the default sits near the 500 to 800 ms settings, not near 2000 ms. Moving from 500 to 2000 ms added about 1.24 s, against a 1.5 s setting change, so generation time is a fixed part of every figure. Five runs per condition with synthetic speech is a small sample. It does not show the default silence value directly, and it does not test barge-in, echo or backchannels. Free-tier status of the key is not shown by the API, so the owner's approval rests on the key being a free-tier key.

## Open items for a follow-up pass
1. Open the Vertex proactive-audio page and confirm the backchannel wording.
2. Find an official source for the `silenceDurationMs` limit, or confirm none exists.
3. Open the Sesame product or demo page and any engineering post. None were found in search.
4. Find any Pi or Inflection engineering or product post on voice. None found.
5. Done 2026-12-07: time-to-first-audio on the default and fixed silence windows (Live probe section). Barge-in on Gemini Live is not yet probed.
