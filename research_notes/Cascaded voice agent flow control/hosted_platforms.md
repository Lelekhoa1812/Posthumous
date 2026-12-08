# Conversational flow controls in hosted voice-agent platforms: ElevenLabs Agents, Vapi, Retell AI, Hume EVI (state as of 9 Dec 2026)

Method and labels. Pages were opened with a fetch tool that returns a model-made extract of the page, not the raw HTML. **VERIFIED** means the page was opened and the extract quoted or listed the value. **SNIPPET** means the value came only from a search-result summary or a third-party page, and the primary page was not opened. **UNVERIFIED** means a community post or an inference. None of the vendor docs pages carried a publication or last-updated date unless stated. ElevenLabs docs now live under `/docs/eleven-agents/`; the old `/docs/agents-platform/` path still served the same page on 9 Dec 2026.

Corrections to earlier repo notes:
- `Natural voice conversation agents/conversation_design.md` and `architectures_latency.md` list the Hume sunset as "conflicting, unresolved". It is now effectively resolved: Hume's live docs index (`dev.hume.ai/llms.txt`) lists only Audio Decisions and Expression Measurement, and the old EVI turn-detection URL now serves the Audio Decisions page (VERIFIED, see section 4). A third-party article quotes Hume's 2 Oct 2026 changelog notice that access ended 13 Nov 2026 (SNIPPET-grade, see section 4). `architectures_latency.md` calls Hume's Octave cloning path "a clear match"; that path should be treated as gone.
- `Memorial agent enterprise gap closure/realtime_voice_pipeline.md` says no Vapi or Retell latency figures were retrieved. Vapi now publishes an illustrative pipeline timeline and endpointing-delay table (section 6). These are vendor examples, not measured p50/p95.
- `turn_taking_barge_in.md` says no sourced method was found for telling backchannels apart from interruptions. All three live platforms now publish one: word lists (Vapi `acknowledgementPhrases`, ElevenLabs `interruption_ignore_terms`) or an engine-side classifier (Retell, ElevenLabs). See sections 1 to 3.

## 1. ElevenLabs Agents: turn eagerness, timeouts, soft-timeout filler, interruptions, backchannel, speculative turn, interrupted-text record

### Takeaway
ElevenLabs exposes the richest turn config of the three live platforms. It has a model-based end-of-turn detector (`turn_v3` default) with three eagerness levels and no published millisecond mapping. It also has a re-engage timeout (default 7 s), an optional silence-to-hang-up timeout (off by default), an off-by-default "soft timeout" filler for slow LLM turns, `speculative_turn` (off), a list of terms that should not count as interruptions, and an `agent_response_correction` event that rewrites the agent's message to what was actually spoken before the barge-in.

### Cited Findings
Turn config (`conversation_config.turn`), from the Create Agent API reference — VERIFIED — [ElevenLabs API, create agent](https://elevenlabs.io/docs/api-reference/agents/create):
- `turn_timeout`: default **7** (seconds). Described as the maximum wait for the user's reply before the agent re-engages them. The conversation-flow guide gives a range of **1 to 30 s**, with no default stated there — VERIFIED — [ElevenLabs conversation flow](https://elevenlabs.io/docs/eleven-agents/customization/conversation-flow.md)
- `initial_wait_time`: default **null**. This is the wait for the user to start when the first message is empty, and it falls back to `turn_timeout` if unset.
- `silence_end_call_timeout`: default **-1** (disabled). It is measured from the time the user last spoke, and the call ends when it is reached.
- `turn_eagerness`: allowed `patient` | `normal` | `eager`, default **`normal`**.
- `spelling_patience`: `auto` | `off`, default **`auto`**. The SDK describes it as waiting longer when the user spells numbers or named entities; `auto` is model-based — VERIFIED — [elevenlabs-js 2.51.0 TurnConfig.d.ts](https://cdn.jsdelivr.net/npm/@elevenlabs/elevenlabs-js@2.51.0/api/types/TurnConfig.d.ts)
- `speculative_turn`: default **false**. SDK text: "When enabled, starts generating LLM responses during silence before full turn confidence is reached", and it "May increase LLM costs" — VERIFIED — same SDK file and API reference.
- `retranscribe_on_turn_timeout`: default **false**. "if VAD detects no speech, attempts to re-transcribe accumulated audio at turn timeout". It disables silence-discount billing for the affected turns — VERIFIED — SDK file.
- `turn_model`: `turn_v2` | `turn_v3`, default **`turn_v3`** — VERIFIED — API reference.
- `interruption_ignore_terms`: no default. These are terms that do not trigger an interruption, matched case-insensitively and exactly. `interruption_ignore_term_languages` turns on preset ignore-term categories for each language. `merge_with_default_ignore_terms` defaults to **false** and adds curated default terms — VERIFIED — API reference. The curated default list itself was not retrieved.
- `transcribe_on_disabled_interruptions`: default **false**. It transcribes the user during non-interruptible agent turns so that the speech carries into the next turn — VERIFIED — API reference.
- `noisy_environment_detection`: default **false**. The default message is "Sorry, I am hearing other people around you. Could you move to a quiet place?" It is spoken at most once per conversation and cannot be interrupted, and it is Enterprise-only — VERIFIED — API reference; [conversation flow](https://elevenlabs.io/docs/agents-platform/customization/conversation-flow)
- `conversation_config.agent.disable_first_message_interruptions`: default **false**. Workflow nodes have `allow_interruptions_on_entry`, default **false** — VERIFIED — API reference.

Soft timeout, which is filler during a slow LLM turn (`turn.soft_timeout_config`) — VERIFIED — API reference and conversation-flow guide:
- `timeout_seconds`: default **-1** (disabled). Range **0.5 to 8.0 s**, recommended **3.0 s**.
- `message`: default **"Hhmmmm...yeah."** (1 to 200 characters). Also `additional_soft_timeout_messages`, `randomize_fillers` (false), `use_llm_generated_message` (false, falls back to the static message on failure, uses up to 4 messages / 1,000 characters of context), `max_soft_timeouts_per_generation` (**1**), `pause_after_filler` (false) and `disable_until_first_user_message` (false).
- The guide says "Soft timeout triggers only once per turn to prevent multiple fillers in succession."

Eagerness semantics — VERIFIED — [conversation flow](https://elevenlabs.io/docs/eleven-agents/customization/conversation-flow.md):
- Eager: "responds quickly to user input, jumping in at the earliest opportunity". Normal: "Balanced turn-taking". Patient: "waits longer before taking its turn". The guide recommends Patient for collecting phone numbers, addresses and emails.
- No millisecond or threshold mapping for the three levels is published. The SDK JSDoc labels the levels Low/Standard/High rather than patient/normal/eager — VERIFIED — [SDK TurnConfig](https://cdn.jsdelivr.net/npm/@elevenlabs/elevenlabs-js@2.51.0/api/types/TurnConfig.d.ts)

Re-engagement and idle handling:
- When `turn_timeout` expires, the agent "re-engages" the user — VERIFIED — API reference. The guide's suggested values are 5 to 10 s for casual or customer-service use, 10 to 30 s for complex responses, 10 to 15 s for information collection, and 15 to 30 s for legal disclaimers. The WhatsApp channel has a 15-minute inactivity timeout — VERIFIED — conversation-flow guide. No re-prompt count limit is documented. The hang-up is controlled separately by `silence_end_call_timeout`.
- `max_duration_seconds`: default **600**, range **60 to 7,200**. `max_duration_warning_seconds` defaults to null — VERIFIED.

Interruptions and backchannels:
- Interruptions are on when `interruption` is a selected client event. The guide advises disabling them "when the complete delivery of information is crucial" — VERIFIED — [conversation flow](https://elevenlabs.io/docs/eleven-agents/customization/conversation-flow.md)
- `agent_response_correction` "Contains truncated response after interruption". It has fields `original_agent_response` and `corrected_agent_response` ("Truncated after interruption") and "Maintains conversation accuracy". `vad_score` is a 0 to 1 probability that the user is speaking. `user_transcript` is the finalised utterance "Used for conversation history" — VERIFIED — [ElevenLabs client events](https://elevenlabs.io/docs/eleven-agents/customization/events/client-events.md)
- ElevenLabs does not document the agent producing backchannels ("mm-hm" while the user talks). Its backchannel handling only covers the user's backchannels, which should not count as interruptions: the blog says its models "differentiate true interruptions from filler words of acknowledgment or thinking", and lists "I see" and "yeah" as words to talk through — VERIFIED (vendor marketing) — [ElevenLabs blog, What is turn taking, J. Limebear, 29 Oct 2026, updated 30 Nov 2026](https://elevenlabs.io/blog/what-is-turn-taking)
- The same blog says turn-taking analyses "tone, rhythm, and word context", with cues such as "falling intonation or a syntactically complete sentence". It also claims a kill signal stops the agent "in under 200 ms" on a genuine interruption — VERIFIED (vendor claim, no method).

### Inferences
- The `agent_response_correction` pattern is the one to copy. Rewrite the stored agent turn to the words actually played before the barge-in, so the LLM's history matches what the listener heard.
- `transcribe_on_disabled_interruptions` matches a memorial need: when the agent must finish a sentence (for example a cited quote), it should still capture what the visitor said and answer it next.
- The default soft-timeout filler ("Hhmmmm...yeah.") is generic. For a memorial persona, use per-persona catalogue fillers with randomisation, one per turn at most, and a delay of about 3 s.
- ElevenLabs separates "re-engage" (7 s default) from "hang up" (disabled by default). That is the right split for grief conversations, where long silences are normal.

### Gaps
- No numeric mapping (silence ms or classifier threshold) for eager, normal and patient. No description of the `turn_v3` model's signals beyond the marketing blog.
- The curated default `interruption_ignore_terms` list was not retrieved. The dedicated interruptions docs page returned HTTP 403.
- No documented re-engage message text or maximum count for `turn_timeout`.
- Whether `speculative_turn` output is discarded or merged when the user resumes is not documented.

## 2. Vapi: startSpeakingPlan, stopSpeakingPlan, idle messages, backchanneling, filler injection

### Takeaway
Vapi's turn logic has two parts. `startSpeakingPlan` controls when the agent speaks: transcriber EOT, then regex rules, then a smart endpointing model or a punctuation heuristic, then a 0.4 s `waitSeconds`. `stopSpeakingPlan` controls when the agent yields: VAD for 0.2 s or N words, a 1 s backoff, and phrase lists that split "mm-hmm" (ignored) from "wait" (instant stop). Idle re-prompts have moved from `messagePlan.idleMessages` (10 s, at most 3) to a `customer.speech.timeout` hook (7.5 s, at most 3). Agent-side backchanneling and filler injection have been removed.

### Cited Findings
startSpeakingPlan — VERIFIED — [Vapi voice pipeline configuration](https://docs.vapi.ai/customization/voice-pipeline-configuration.md); [Vapi speech configuration](https://docs.vapi.ai/customization/speech-configuration); [Vapi API, create assistant](https://docs.vapi.ai/api-reference/assistants/create):
- Pipeline order: user audio → VAD → transcription → endpoint decision → LLM → TTS → `waitSeconds` → audio. Endpointing is checked in order: transcriber EOT, then `customEndpointingRules`, then `smartEndpointingPlan` or the heuristic `transcriptionEndpointingPlan`. "The LLM request is sent immediately after the endpoint decision."
- `waitSeconds`: default **0.4**, range **0 to 5**.
- `transcriptionEndpointingPlan`: `onPunctuationSeconds` **0.1**, `onNoPunctuationSeconds` **1.5**, `onNumberSeconds` **0.5**. Priority: a number at the end, then punctuation, then no punctuation. Used for the `vapi` provider and non-English calls. A schema maximum of 3 s is SNIPPET only — [search summary of Vapi schema mirror](https://apis.io/schemas/vapi/vapi-transcriptionendpointingplan/)
- `customEndpointingRules`: default `[]`. Each rule has a `type`, `regex` and `timeoutSeconds`, and a matching rule overrides the smart or heuristic plan.
- `smartEndpointingEnabled` is marked deprecated. The `smartEndpointingPlan` providers are Off (default), `livekit` (English only, recommended for English, with a `waitFunction` such as `"2000 / (1 + exp(-10 * (x - 0.5)))"` or `"200 + 8000 * x"`), `vapi`, and `custom-endpointing-model` (POSTs the transcript to your server, which returns `timeoutSeconds` from 0 to 15, reset on each new transcript). `deepgram-flux` is set on the transcriber, with `eotThreshold` default **0.7** and `eotTimeoutMs` default **5000**. `assembly` is also set on the transcriber, with no defaults given.

stopSpeakingPlan — VERIFIED — same three pages:
- `numWords`: default **0**, range 0 to 10. At 0, interruption is VAD-based. The docs suggest 2 to 3 words for clinic-style calls, to avoid stops on brief acknowledgements.
- `voiceSeconds`: default **0.2**, range 0 to 0.5, used when `numWords` is 0.
- `backoffSeconds`: default **1**, range 0 to 10. It is the "seconds to wait before the assistant will start talking again after being interrupted" and blocks all assistant audio.
- `acknowledgementPhrases` default (interruption ignored): `["i understand","i see","i got it","i hear you","im listening","im with you","right","okay","ok","sure","alright","got it","understood","yeah","yes","uh-huh","mm-hmm","gotcha","mhmm","ah","yeah okay","yeah sure"]`.
- `interruptionPhrases` default (instant pipeline clear): `["stop","shut","up","enough","quiet","silence","but","dont","not","no","hold","wait","cut","pause","nope","nah","nevermind","never","bad","actually"]`.
- Evaluation order: `interruptionPhrases`, then `acknowledgementPhrases`, then the `numWords` threshold. If the threshold is met, the pipeline is cleared and `backoffSeconds` applies.

Idle re-prompts and silence:
- The current docs use the hook `customer.speech.timeout`, dashboard name "Idle Messages". `timeoutSeconds` defaults to **7.5** (range 1 to 1000), `triggerMaxCount` to **3** (1 to 10 per call), and `triggerResetMode` to **`never`** (or `onUserSpeech`). Actions are `say.exact` or `say.prompt`. "When a user stops speaking, Vapi starts a timer." Idle messages are suppressed during tool calls and warm transfers. The docs advise allowing 2 to 3 s for audio processing, and say `say.prompt` takes 1 to 2 s to generate — VERIFIED — [Vapi idle messages](https://docs.vapi.ai/assistants/idle-messages)
- The legacy `messagePlan` has `idleTimeoutSeconds` default **10**, `idleMessageMaxSpokenCount` default **3**, `idleMessages` default null (so nothing is spoken), and `idleMessageResetCountOnUserSpeechEnabled` default false. The timer starts when the assistant finishes speaking — SNIPPET — [search summary citing Vapi Ruby SDK docs](https://www.rubydoc.info/gems/vapi_server_sdk/Vapi/MessagePlan). A 5 to 60 s range comes from a community post and is UNVERIFIED. **Conflict:** the legacy default is 10 s and the hook default is 7.5 s, and the two docs disagree on when the timer starts (assistant finishes speaking, or user stops speaking).
- `silenceTimeoutSeconds` (end call): the dashboard accepts 5 to 3,600 s and the schema gives no default. `maxDurationSeconds` defaults to **600**, range 10 to 43,200 — VERIFIED — [Vapi call timeout settings](https://docs.vapi.ai/documentation/assistants/conversation-behavior/call-timeout-settings.md)

Backchanneling and filler:
- `backchannelingEnabled` was removed from Assistant/AssistantOverrides in the October 2024 changelog. `fillerInjectionEnabled` was removed from voice configs in November 2024. A support reply says better results come from prompting. The squad API reference still lists both fields, so the docs are inconsistent — SNIPPET — [Vapi changelog 2024-10-25](https://docs.vapi.ai/whats-new/2024/10/25); [Vapi changelog 2024-11-24](https://docs.vapi.ai/whats-new/2024/11/24)
- Vapi documents no LLM-latency filler equivalent to ElevenLabs' soft timeout. None was found.

Denoising: `backgroundSpeechDenoisingPlan` combines Krisp `smartDenoisingPlan` with an experimental `fourierDenoisingPlan`, and no defaults are listed — VERIFIED — API reference.

### Inferences
- The two phrase lists are a cheap, transparent way to separate backchannels from interruptions, and they suit a cascade. Note that "no", "not", "but" and "actually" force an instant stop. In a memorial setting, "no, that's not right" is a correction, and the agent should stop and repair.
- `onNoPunctuationSeconds` = 1.5 s with a 3 s cap is short for elderly or grieving speakers. Vapi users report cut-offs even at the maximum (UNVERIFIED community reports). The `custom-endpointing-model` hook, where your own server returns a timeout per transcript, is the extension point for language-aware patience.
- The 1 s `backoffSeconds` after a barge-in is worth copying. It stops the agent re-starting into a user who paused briefly mid-interruption.

### Gaps
- No official statement of what is stored in history for an interrupted assistant turn.
- No LiveKit `waitFunction` default in the docs, and no Krisp endpointing settings on the fetched page.
- The current status of `messagePlan.idleMessages` versus hooks is unclear: both are documented and neither is marked deprecated in what was fetched.

## 3. Retell AI: responsiveness, interruption sensitivity, backchannel, reminders, end-call-on-silence

### Takeaway
Retell keeps turn control to a few 0 to 1 sliders. `responsiveness` maps to an added wait of 0 to 5.5 s, `interruption_sensitivity` (0 = never interruptible) sets how easily the agent yields, and engine-timed agent backchannels are off by default with a frequency of 0.8 when on. A single reminder fires after 10 s of silence, and the call ends after 600 s of silence. Retell does not expose the turn model itself.

### Cited Findings
Agent API fields — VERIFIED — [Retell create agent API](https://docs.retellai.com/api-references/create-agent):
- `responsiveness`: 0 to 1, default **1**. `enable_dynamic_responsiveness`: default **false**, "adjust how quickly it responds based on the user's speech rate".
- `interruption_sensitivity`: 0 to 1, default **1**. `allow_dtmf_interruption`: default false.
- `enable_backchannel`: default off. `backchannel_frequency`: 0 to 1, default **0.8**. `backchannel_words`: defaults depend on the provider.
- `reminder_trigger_ms`: default **10000**. `reminder_max_count`: default **1** (0 disables).
- `end_call_after_silence_ms`: default **600000**, minimum 10,000. "If users stay silent for a period after agent speech, end the call."
- `begin_message_delay_ms`: 0 to 5,000, default 0. `max_call_duration_ms`: default 3,600,000 (60,000 to 7,200,000).
- `denoising_mode`: default `noise-cancellation` (alternatives `no-denoise` and `noise-and-background-speech-cancellation`). `stt_mode`: `fast` (default), `accurate` or `custom`. `custom_stt_config.endpointing_ms` has minimums by provider (Deepgram 10, Azure/AssemblyAI/Muse 100, Soniox 500), and Muse "detects turn ends itself and ignores this value".
- `voice_speed` 0.5 to 2 (default 1). `enable_dynamic_voice_speed` default false. `ambient_sound` presets (coffee-shop, call-center, and others) are available.

Semantics — VERIFIED — [Retell, turn-taking and interruptions (learn article, no date, refers to settings "as of October 2026")](https://www.retellai.com/learn/how-ai-voice-agents-handle-interruptions-and-natural-turn-taking):
- Response wait formula: "Added wait (seconds) = 1 + 0.5 × ((0.9 − responsiveness) ÷ 0.1)" for responsiveness 0 to 0.9, and no added wait at 1. That gives 0.9 → 1.0 s, 0.7 → 2.0 s and 0 → 5.5 s. It is a minimum: the orchestration "holds off longer when it detects the caller has not finished their thought."
- Interruption sensitivity: lower values make the caller speak longer or say more words before the agent yields, and 0 means the caller cannot interrupt. **Default conflict:** new dashboard agents start at **0.9**, while the API default is **1**.
- The Deepgram endpointing slider runs 100 to 10,000 ms with a dashboard default of 1,000 ms. The agent can output `NO_RESPONSE_NEEDED` to stay silent.
- Backchannel timing: "When our engine determines that a backchannel is possible and appropriate", and frequency 0 means never, 1 means "always when possible". Default English words: ElevenLabs voices use "okay", "uh-huh", "mhmm", "yah"; OpenAI and Deepgram voices use "okay", "uh-huh", "yah". It is available only "where supported by the selected voice" — VERIFIED — [Retell, add backchannel](https://docs.retellai.com/build/interaction-configuration)
- Per-node overrides in conversation flows cover interruption sensitivity, response wait, voice speed and DTMF interruption — SNIPPET — [Retell conversation-flow global settings](https://docs.retellai.com/build/conversation-flow/global-setting)

Custom-LLM WebSocket (how turns reach your own LLM) — VERIFIED — [Retell LLM WebSocket](https://docs.retellai.com/api-references/llm-websocket):
- `interaction_type`: `ping_pong`, `update_only`, `response_required` and `reminder_required`. `response_id` auto-increments: "When a new response is needed, a new event with response id will be sent, and all previous responses will be discarded."
- Per-event `no_interruption_allowed`: "agent would not get interrupted by user for content in this event". `content_complete` marks the last chunk. `turntaking` is `agent_turn` or `user_turn`.
- The transcript is described only as "Complete live transcript collected in the call so far". The docs do not say whether an interrupted agent utterance is truncated in it.

### Inferences
- `no_interruption_allowed` per response chunk is the right granularity for a memorial agent. For example, the cited-evidence sentence can be made non-interruptible while the rest stays interruptible.
- The responsiveness formula shows that hosted defaults favour speed (no added wait). A memorial deployment would want roughly 0.7 to 0.8 (2.0 to 1.5 s minimum wait) plus dynamic responsiveness. Validate this on real reminiscence speech.
- Retell is the only live platform here that generates agent backchannels, but it does not publish how timing is decided or any evaluation.

### Gaps
- The Retell turn-taking model's signals, accuracy, and how `responsiveness` combines with endpointing are not published.
- Whether interrupted agent text is truncated in `transcript` is not documented.
- Community reports (a thread around 2025) say sensitivity behaved as if binary — UNVERIFIED — [Retell community](https://community.retellai.com/t/interruption-sensitivity-doesnt-work/358/1).

## 4. Hume EVI: end-of-turn detection, interruption, inactivity, latency

### Takeaway
Treat Hume EVI as discontinued. A third-party article quotes Hume's 2 Oct 2026 changelog: "Hume is sunsetting the TTS and EVI APIs", with access ending 13 Nov 2026. Hume's live docs no longer contain any EVI pages. The pre-sunset parameters below can only be documented from search snippets, and they are a design reference only.

### Cited Findings
- Hume's live docs index lists only Audio Decisions and Expression Measurement (plus a Home index). The per-product changelogs are only for those two. The old EVI URLs (`/docs/speech-to-speech-evi/configuration/turn-detection`, `.../interruptibility`) now serve the Audio Decisions page — VERIFIED — [dev.hume.ai/llms.txt](https://dev.hume.ai/llms.txt); [Hume changelog index](https://dev.hume.ai/home/changelog.md); [old EVI turn-detection URL](https://dev.hume.ai/docs/speech-to-speech-evi/configuration/turn-detection)
- Sunset notice: "Hume is sunsetting the TTS and EVI APIs." "Access ends November 13, 2026 at 12:01 a.m. EST, and both APIs remain fully supported until then." The article attributes this to Hume's developer changelog of 2 Oct 2026, archived 3 Oct. The article is affiliate-linked and dated 11 to 12 Nov 2026 — VERIFIED as quoted by a third party; Hume's own notice was not opened — [Stork, Hume AI alternatives 2026](https://www.stork.ai/blog/hume-ai-alternatives-2026.md)
- Last feature releases: EVI 4-mini with Octave 2 TTS, and mid-session voice switching, both October 2026 — VERIFIED (aggregator) — [Releasebot Hume](https://releasebot.io/updates/hume/hume)
- Pre-sunset parameters, from search summaries only — SNIPPET — [Hume timeouts (dead link)](https://dev.hume.ai/docs/speech-to-speech-evi/configuration/timeouts); [Hume interruption (dead link)](https://dev.hume.ai/docs/speech-to-speech-evi/configuration/interruption):
  - `turn_detection.end_of_turn_silence_ms`: range 500 to 3,000 ms, default 800 ms according to an aggregator. Another blog lists no default. This is a silence threshold; no prosody-based detector was documented in what was found.
  - `interruption.min_interruption_ms`: default 800 ms, range 50 to 2,000 ms. By default EVI stops "as soon as it detects speech". Hume advised pairing a higher `min_interruption_ms` with a higher `end_of_turn_silence_ms` for patient interactions.
  - Inactivity timeout: default 120 s (30 to 1,800). Max duration default 1,800 s (30 min). With an inactivity message enabled, EVI speaks it and waits another 15 s before ending; without one, the connection ends immediately.
- No published EVI voice-to-voice latency was found in any fetched source.

### Inferences
- The one EVI behaviour worth keeping is the warn-then-wait inactivity pattern (speak a message, give 15 s grace, then close). The repo should drop EVI as a candidate provider.
- The claim that EVI did prosody-based end-of-turn detection could not be confirmed. The only documented controls were silence-based.

### Gaps
- Hume's own sunset notice and the EVI docs could not be opened (Wayback fetch is blocked for this tool). All EVI defaults stay SNIPPET-grade.
- No EVI latency, interruption-accuracy or user-study figures were found.

## 5. What happens if the user resumes speaking right after the agent decides the turn has ended

### Takeaway
None of the platforms documents a "merge the resumed speech into the same user turn" guarantee. The documented or observed pattern is cancel-and-supersede: the in-flight LLM request is aborted or discarded, a new request carries the updated transcript, and the backoff or wait windows reduce false starts.

### Cited Findings
- Retell: "When a new response is needed, a new event with response id will be sent, and all previous responses will be discarded." Your server "can stop responding to the previous response" — VERIFIED — [Retell LLM WebSocket](https://docs.retellai.com/api-references/llm-websocket)
- Vapi: the docs say only that the LLM request is sent immediately after the endpoint decision, and that `waitSeconds` (0.4 s) applies before audio — VERIFIED — [Vapi voice pipeline](https://docs.vapi.ai/customization/voice-pipeline-configuration.md). Community logs show a "Completion Request Aborted" when speech resumes after the 1,500 ms endpoint, after which endpointing is postponed. Another report shows earlier turns merged into one message — UNVERIFIED — [Vapi support thread 26878203](https://support.vapi.ai/t/26878203/multiple-input-messages-to-custom-llm); [thread 33141881](https://support.vapi.ai/t/33141881/interruption-not-sending-latest-message-to-custom-llm). Staff advise raising `waitSeconds` to about 0.8 — UNVERIFIED — [thread 26927940](https://support.vapi.ai/t/26927940/vapi-send-partial-transcription-to-custom-llm)
- ElevenLabs: `speculative_turn` starts generation "before full turn confidence is reached", but the fate of the speculative output is not documented. `transcribe_on_disabled_interruptions` carries speech captured during non-interruptible turns "into the next turn" — VERIFIED — [ElevenLabs API](https://elevenlabs.io/docs/api-reference/agents/create); [SDK](https://cdn.jsdelivr.net/npm/@elevenlabs/elevenlabs-js@2.51.0/api/types/TurnConfig.d.ts)
- Hume: not documented in any reachable source.

### Inferences
- The safe pattern to copy is the following. Treat any LLM work started before audio playback as speculative and keyed by a monotonically increasing turn id, as Retell's `response_id` does. On renewed user speech, discard it and re-issue it with the concatenated user transcript, so the resumed speech is treated as one turn.
- Vapi's `waitSeconds` and ElevenLabs' speculative mode show the trade-off: speculation lowers latency but costs extra LLM calls when users resume.

### Gaps
- No platform publishes how often resumes happen or what share of speculative responses are discarded.

## 6. Published latency, interruption-accuracy and user-study numbers

### Takeaway
Only vendor-illustrative numbers exist. None of the four platforms publishes measured end-to-end p50/p95, false-interruption rates or user studies for its turn-taking controls.

### Cited Findings
- Vapi's illustrative figures: VAD interruption detection about 50 to 100 ms, transcription-based interruption 200 to 500 ms, LLM about 800 ms, TTS about 500 ms, and an example total of 2.3 s. The endpointing delay at 50% completion confidence is about 200 ms (aggressive), 800 ms (normal) or 2,700 ms (conservative); at 90% it is about 50, 300 or 700 ms. Total response is about 1.9 s (aggressive) to 4.7 s (conservative) — VERIFIED (vendor example, not measurement) — [Vapi voice pipeline](https://docs.vapi.ai/customization/voice-pipeline-configuration.md)
- ElevenLabs: "142 ms median time from request to audible speech" (Eleven v4 Turbo with ElevenAgents). This is TTS-side and not voice-to-voice, and no conditions are given. The interruption kill signal is "in under 200 ms" — VERIFIED (vendor marketing) — [ElevenLabs blog](https://elevenlabs.io/blog/what-is-turn-taking)
- Retell cites the human mean reply gap of about 208 ms across 10 languages (Stivers et al. 2009) but gives no Retell figures — VERIFIED — [Retell learn article](https://www.retellai.com/learn/how-ai-voice-agents-handle-interruptions-and-natural-turn-taking)
- EVA-Bench (arXiv 2605.13841) lists ElevenLabs "Speculative turn | enabled" as an evaluated agent setting — SNIPPET; results not read — [EVA-Bench](https://arxiv.org/pdf/2605.13841)

### Inferences
- Any latency target for Posthumous must come from its own measurements. Vendor tables are useful only for setting the order of magnitude of each stage.

### Gaps
- EVA-Bench results for ElevenLabs agents were not opened. It is the most promising independent comparison and should be read next.
- No interruption precision or recall, and no user-study data, for any platform.

## 7. Cross-platform parameter table and the behaviours a grounded memorial agent should copy

### Takeaway
The best combination to copy is:
- ElevenLabs' separate re-engage and hang-up timers, its truncated-response correction, and its transcription during non-interruptible speech.
- Vapi's explicit acknowledgement and interruption phrase lists, its backoff after barge-in, and its regex or server-returned endpoint timeouts.
- Retell's discard-by-response-id rule and its non-interruptible flag per chunk.
- Hume's warn, wait 15 s, then close rule for inactivity.

All of these should run with patience settings longer than the vendor defaults.

### Cited Findings
| Concern | ElevenLabs Agents | Vapi | Retell | Hume EVI (sunset 13 Nov 2026) |
|---|---|---|---|---|
| End-of-turn model | `turn_model` default `turn_v3`; `turn_eagerness` patient/normal/eager, default normal (V) | `smartEndpointingPlan` default Off; heuristic 0.1 / 1.5 / 0.5 s; `customEndpointingRules` [] (V) | Engine-internal; `responsiveness` default 1 → 0 to 5.5 s added wait (V) | `end_of_turn_silence_ms` 500 to 3,000, default 800? (S) |
| Post-EOT delay | n/a (`speculative_turn` false) (V) | `waitSeconds` 0.4 (0 to 5) (V) | Included in responsiveness (V) | — |
| Spelling/number patience | `spelling_patience` auto (V) | `onNumberSeconds` 0.5 (V) | — | — |
| Barge-in threshold | Model plus `interruption_ignore_terms` (V) | `voiceSeconds` 0.2 or `numWords` 0; phrase lists (V) | `interruption_sensitivity` 1 (API) / 0.9 (dashboard) (V) | `min_interruption_ms` 800 (50 to 2,000) (S) |
| Post-barge-in backoff | — | `backoffSeconds` 1 (V) | — | — |
| Non-interruptible speech | Client event off; `disable_first_message_interruptions` false; `transcribe_on_disabled_interruptions` false (V) | `interruptionPhrases` only (V) | `interruption_sensitivity` 0; `no_interruption_allowed` per event (V) | — |
| Agent backchannel | Not documented | Removed Oct 2024 (S) | `enable_backchannel` false; frequency 0.8 (V) | — |
| LLM-latency filler | Soft timeout −1 (off), recommended 3 s, "Hhmmmm...yeah.", once per turn (V) | `fillerInjectionEnabled` removed Nov 2024 (S) | — | — |
| Idle re-prompt | `turn_timeout` 7 s (1 to 30) re-engage (V) | Hook 7.5 s ×3 (V); legacy 10 s ×3 (S) | `reminder_trigger_ms` 10,000 ×1 (V) | Inactivity message, then 15 s grace (S) |
| Silence hang-up | `silence_end_call_timeout` −1 (off) (V) | `silenceTimeoutSeconds` 5 to 3,600 dashboard (V) | `end_call_after_silence_ms` 600,000 (V) | Inactivity 120 s (30 to 1,800) (S) |
| Max session | 600 s (60 to 7,200) (V) | 600 s (10 to 43,200) (V) | 3,600,000 ms (V) | 1,800 s (S) |
| Interrupted text record | `agent_response_correction` truncated text (V) | Not documented | Not documented | — |

(V) = VERIFIED, (S) = SNIPPET. Sources are as cited in sections 1 to 4.

### Inferences
Behaviour spec for the memorial agent. These are design inferences from the table, not vendor facts:
1. End of turn: use a model-based EOT with a patient profile. Keep a no-punctuation fallback of at least 2.5 s and a longer wait after numbers and names (Vapi and ElevenLabs both special-case these).
2. Barge-in: VAD for at least 0.2 s plus an acknowledgement list, so "mm", "vâng" and "ừ" do not stop speech. Use an explicit stop list, and then a backoff of about 1 s before resuming. Localise both lists for Vietnamese; no vendor ships one that was verified.
3. Truncation: store only the played prefix of an interrupted agent turn (ElevenLabs correction pattern). Citations attached to unplayed sentences must be dropped from the record.
4. Protected spans: mark the sentence that carries the cited claim as non-interruptible (Retell `no_interruption_allowed`), but keep transcribing the user and answer next turn (ElevenLabs `transcribe_on_disabled_interruptions`).
5. Speculation: start the LLM early only under a turn id, and discard on resumed speech (Retell `response_id`).
6. Latency masking: one persona-appropriate filler per turn at about 3 s (ElevenLabs soft timeout), never repeated, drawn from a catalogue rather than LLM-generated.
7. Idle: one gentle re-engagement after about 10 s or more (Retell's single reminder by default), no auto-hang-up during grief silences, and a warn-then-grace close only near the session cap (Hume pattern).

### Gaps
- None of these combinations has published evaluation data. Validate them with the repo's own turn-taking benchmarks.
