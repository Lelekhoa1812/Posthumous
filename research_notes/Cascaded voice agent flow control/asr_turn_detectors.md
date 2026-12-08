# ASR-side turn detection: Deepgram Flux, AssemblyAI streaming, ElevenLabs Scribe realtime, Kyutai Unmute (state as of 2026-12-09)

Research date: 2026-12-09. Labels: **VERIFIED** = I opened the primary page or source file in this session. **SNIPPET** = seen only in a search-result summary. **INFERRED FROM EXAMPLE** = read off an example payload, not stated as a rule. None of the vendor docs pages carried a visible publication date unless stated. All latency and accuracy figures are vendor-stated unless marked otherwise; none were independently reproduced.

Corrections to existing repo notes (`research_notes/Natural voice conversation agents/turn_taking_barge_in.md` and `vietnamese_realtime.md`) are flagged inline as **CORRECTION**.

## Deepgram Flux: events, parameters, eager EoT guidance, numbers, languages

### Takeaway
Flux is a turn-aware STT that emits a small state machine (StartOfTurn → Update* → [EagerEndOfTurn → (TurnResumed → Update*)…] → EndOfTurn) over one WebSocket. Its eager mode is explicitly speculative: start the LLM on EagerEndOfTurn, cancel on TurnResumed, and commit on EndOfTurn, whose transcript is guaranteed to equal the last EagerEndOfTurn transcript. Deepgram claims this trims 150–250 ms at a cost of 50–70% more LLM calls. Flux does not support Vietnamese.

### Cited Findings
**States and events (VERIFIED)**
- States: Initial (Ready), TurnOngoing (Speaking), AwaitingEnd (Processing). Transitions: Initial→TurnOngoing on `StartOfTurn`; TurnOngoing→AwaitingEnd on `EagerEndOfTurn`; AwaitingEnd→TurnOngoing on `TurnResumed`; AwaitingEnd→Initial on `EndOfTurn`; TurnOngoing or AwaitingEnd→Initial on `ForceEndTurn` — [Deepgram Flux state page](https://developers.deepgram.com/docs/flux/state)
- Rules stated on that page: `Update` is sent "approximately every 0.25 seconds of transcribed audio" unless a state change occurred; `EagerEndOfTurn` always contains a non-empty transcript; `TurnResumed` can only follow an `EagerEndOfTurn`; the `EndOfTurn` transcript matches the immediately preceding `EagerEndOfTurn` transcript, and if the transcript changes a `TurnResumed` occurs first; `turn_index` increments immediately after `EndOfTurn`; every `EndOfTurn` carries `trigger` = `model`, `manual` or `timeout` — [Deepgram Flux state page](https://developers.deepgram.com/docs/flux/state)
- TurnInfo fields shown in the examples: `event`, `turn_index`, `audio_window_start`, `audio_window_end`, `transcript`, `words` (word, confidence, start, end), `end_of_turn_confidence`, `trigger` on EndOfTurn, and `languages` / `languages_hinted` on `flux-general-multi` — [Deepgram Flux state page](https://developers.deepgram.com/docs/flux/state)
- `turn_index` stays the same across EagerEndOfTurn/TurnResumed within one turn (INFERRED FROM EXAMPLE: all events show 0 until EndOfTurn; not stated as a rule). `TurnResumed` carries a transcript in Deepgram's example — [Deepgram Flux state page](https://developers.deepgram.com/docs/flux/state). Cartesia's Flux migration guide says its own `turn.resume` does not carry a transcript (SNIPPET) — [Cartesia migrate from Flux](https://docs.cartesia.ai/use-the-api/stt/turns/migrate-from-deepgram-flux)
- Barge-in: Deepgram recommends using `StartOfTurn` because it is "more reliable than an external VAD" and "every `StartOfTurn` is guaranteed to contain a non-empty transcript" — [Deepgram Flux state page](https://developers.deepgram.com/docs/flux/state)
- `ForceEndTurn` with no active turn (before StartOfTurn or after EndOfTurn) is ignored with a Warning; no EndOfTurn is emitted and `turn_index` does not advance (SNIPPET) — [Deepgram force end turn](https://developers.deepgram.com/docs/flux/force-end-turn)

**Parameters (VERIFIED)**
- `eot_threshold`: 0.5–1.0, default 0.7 (Deepgram Voice Agent API default 0.8). 1.0 suppresses model-based EndOfTurn — [Deepgram Flux configuration](https://developers.deepgram.com/docs/flux/configuration)
- `eager_eot_threshold`: 0.3–0.9, default unset (eager mode off). Must be ≤ `eot_threshold`. Setting it "Enables `EagerEndOfTurn` and `TurnResumed` events" — [Deepgram Flux configuration](https://developers.deepgram.com/docs/flux/configuration)
- `eot_timeout_ms`: 500–60000 ms, default 5000 ms. Silence that forces EndOfTurn regardless of confidence; timer resets on speech — [Deepgram Flux configuration](https://developers.deepgram.com/docs/flux/configuration)
- `language_hint`: biases `flux-general-multi` toward given languages — [Deepgram Flux configuration](https://developers.deepgram.com/docs/flux/configuration)
- Deepgram presets: Simple (`eot_threshold` 0.7); Low-latency (`eager_eot_threshold` 0.4, `eot_threshold` 0.7, `eot_timeout_ms` 6000); High-reliability (`eot_threshold` 0.85, `eot_timeout_ms` 8000); Complex pipeline / RAG / tools (`eager_eot_threshold` 0.4, `eot_threshold` 0.85, `eot_timeout_ms` 7000); Multilingual (`flux-general-multi`, `language_hint`, `eot_threshold` 0.7) — [Deepgram Flux configuration](https://developers.deepgram.com/docs/flux/configuration)
- The October 2025 launch blog called the timeout `eot_silence_threshold_ms` (default 5000); the current docs call it `eot_timeout_ms` — [Flux launch blog](https://deepgram.com/blog/introducing-flux-conversational-speech-recognition); [Flux configuration](https://developers.deepgram.com/docs/flux/configuration)

**Eager EoT guidance (VERIFIED)**
- On `EagerEndOfTurn`: send the transcript to the LLM and draft, do not finalise. On `TurnResumed`: treat as cancellation and discard or revise the draft, then wait for the next Eager/EndOfTurn. On `EndOfTurn`: deliver; the transcript "will exactly match the EagerEndOfTurn transcript", so cached drafts can be reused — [Deepgram eager EoT guide](https://developers.deepgram.com/docs/flux/voice-agent-eager-eot)
- Cost and tuning advice: use smaller, faster models for eager drafts and the full LLM only on EndOfTurn; track the ratio of EagerEndOfTurn→TurnResumed versus EndOfTurn to tune thresholds. Most developers will find EndOfTurn alone fast enough — [Deepgram eager EoT guide](https://developers.deepgram.com/docs/flux/voice-agent-eager-eot)
- Claimed savings: "trimming that last 100-200ms" and "50-70% more LLM calls" — [Deepgram eager EoT guide](https://developers.deepgram.com/docs/flux/voice-agent-eager-eot). Launch blog: with `eager_eot_threshold` 0.3–0.5, EagerEndOfTurn arrives 150–250 ms before EndOfTurn, at 50–70% more LLM calls — [Flux launch blog](https://deepgram.com/blog/introducing-flux-conversational-speech-recognition)

**Published numbers (VERIFIED, vendor-stated, no dataset or sample size given)**
- Launch 1 Oct 2025. EoT "p90 (p95) latency of 1 second (1.5 seconds)"; 200–600 ms lower agent response latency than pipeline approaches; ~30% fewer false interruptions versus silence VAD, semantic endpointing layers and standalone classifiers. WER "nearly the same" as Nova-3; precision/recall/VAQI only in charts — [Flux launch blog](https://deepgram.com/blog/introducing-flux-conversational-speech-recognition)
- **CORRECTION** to `turn_taking_barge_in.md`: the "about 260 ms p50" figure remains SNIPPET-only; the launch blog I opened gives no p50. The p90 1 s / p95 1.5 s figures are now VERIFIED from the blog, not just snippets.

**Languages (VERIFIED)**
- Two Flux models: `flux-general-en` (English, all accents) and `flux-general-multi` (en, es, fr, de, hi, ru, pt, ja, it, nl). Vietnamese is not supported by any Flux model; Nova-3 and Nova-2 list `vi` — [Deepgram models and languages](https://developers.deepgram.com/docs/models-languages-overview). This confirms the existing note in `vietnamese_realtime.md`.

### Inferences
- Flux's strongest design idea for a cascade is the **transcript-equality invariant**: a speculative draft is valid if and only if no TurnResumed arrived. That makes cache reuse a cheap identity check (`turn_index` + transcript string) rather than a fuzzy comparison.
- With Flux, "user resumes after an eager EoT" is a normal in-turn event (TurnResumed, same turn). "User resumes after a final EndOfTurn" is a new turn (new `turn_index`, new StartOfTurn), so the client must decide itself whether to treat it as barge-in or as a continuation.
- Flux cannot be used for Vietnamese, so for this project it is a pattern to copy, not a candidate provider.

### Gaps
- No Deepgram source states what happens if `eager_eot_threshold` > `eot_threshold` (error or clamp), or the precise semantics of `audio_window_*` after a TurnResumed.
- No independent measurement of Flux EoT latency or of the real EagerEndOfTurn→TurnResumed rate.
- Post-October-2025 Flux pricing was not checked.

## AssemblyAI streaming: turn parameters, formatted turns, numbers, languages

### Takeaway
AssemblyAI's streaming docs have moved on from the Universal-Streaming parameters named in the brief. Current models (`universal-3-6-pro`, `assemblyai-stt-3-7-realtime`, `assemblyai-stt-3-7-realtime-agent`) use `mode` presets plus `min_turn_silence` / `max_turn_silence`, an after-silence "is the transcript complete?" check, and entity-aware holds. `end_of_turn_confidence_threshold` and `min_end_of_turn_silence_when_confident` are legacy and reportedly deprecated. AssemblyAI has no eager/resumed event pair; a turn is either partial (`end_of_turn:false`) or final.

### Cited Findings
**Current parameters (VERIFIED)**
- `min_turn_silence` (silence before the end-of-turn check): `min_latency` 128 ms, `balanced` 128 ms, `max_accuracy` 512 ms; 640 ms with `speaker_labels`. On `assemblyai-stt-3-7-realtime`, values below 320 ms have no effect — [AssemblyAI turn detection](https://www.assemblyai.com/docs/streaming/turn-detection)
- `max_turn_silence` (forced end): `min_latency` 640 ms, `balanced` 1280 ms, `max_accuracy` 1280 ms (2560 ms on `assemblyai-stt-3-7-realtime`); 768 ms with `speaker_labels`; 10000 ms in `manual` mode — [AssemblyAI turn detection](https://www.assemblyai.com/docs/streaming/turn-detection)
- **CORRECTION** to `turn_taking_barge_in.md`: it gives `max_accuracy` `max_turn_silence` as 2560 ms generally; the page I opened gives 1280 ms, with 2560 ms only on `assemblyai-stt-3-7-realtime`. The inference there ("AssemblyAI `max_accuracy` 2.5 s") should be scoped to that model.
- `vad_threshold` default 0.2 (raise to reduce false interruptions). `interruption_delay` 0–1000 ms delay before the first partial after speech onset: `universal-3-6-pro` 0 / 500 / 500 ms by mode; 0 in every mode on `assemblyai-stt-3-7-realtime-agent`; no effect on `assemblyai-stt-3-7-realtime`. `mode=manual` only on `assemblyai-stt-3-7-realtime-agent` (others return error 3006) — [AssemblyAI turn detection](https://www.assemblyai.com/docs/streaming/turn-detection)
- Decision logic: the server does not end turns on silence alone. After `min_turn_silence` it evaluates the transcript so far: complete → turn ends; incomplete → partial emitted, turn held; ends in a possibly-continuing entity (digits, codes, emails, names, dates) → held even if it reads complete; any turn ends at `max_turn_silence` — [AssemblyAI turn detection](https://www.assemblyai.com/docs/streaming/turn-detection)
- Messages: `SpeechStarted` (`timestamp`, `confidence`), then `Turn` messages with `turn_order`, `end_of_turn` (false for partials, true for final), `turn_is_formatted` (finals are fully formatted), `transcript`, `end_of_turn_confidence`. Each message re-transcribes the whole turn, so replace rather than append. `ForceEndpoint` ends the current turn immediately; `UpdateConfiguration` changes `min_turn_silence`, `max_turn_silence`, `vad_threshold`, `interruption_delay`, `mode` mid-stream — [AssemblyAI turn detection](https://www.assemblyai.com/docs/streaming/turn-detection)
- Numbers (Universal-3.6 Pro, `balanced`, vendor voice-agent benchmark): entity-aware endpointing cut phone-number entity error from 7.0% to 2.2%, median EoT latency unchanged, p90 EoT latency 0.83 s → 1.64 s, about one turn in ten held. `assemblyai-stt-3-7-realtime`: first partial ~0.8 s after speech onset; EoT check never before 320 ms of silence; partials every ~1–1.5 s; manual mode max turn 60 s — [AssemblyAI turn detection](https://www.assemblyai.com/docs/streaming/turn-detection)
- Earlier vendor figure (already in repo notes): 307 ms median after end of speech on Pipecat's benchmark — [AssemblyAI latency blog](https://www.assemblyai.com/blog/real-time-stt-latency-benchmarks-voice-agents) (not re-opened)

**Legacy Universal-Streaming parameters (SNIPPET, conflicting)**
- The legacy turn-detection page gives `min_end_of_turn_silence_when_confident` default 160 ms and `end_of_turn_confidence_threshold` default 0.7; the general streaming page says 400 ms; the Node SDK reference lists 0 and 0.01; LiveKit says AssemblyAI's server default threshold is 0.4. Sources say `min_end_of_turn_silence_when_confident` is deprecated in favour of `min_turn_silence`, and the threshold "only applies to universal-streaming models" and not `u3-rt-pro` — search summary over [legacy turn detection](https://assemblyai.com/docs/speech-to-text/universal-streaming/turn-detection), [LiveKit AssemblyAI plugin](https://docs.livekit.io/agents/models/stt/plugins/assemblyai/). When I opened the legacy URL it served the current page, which does not mention these parameters (VERIFIED that they are absent from current docs).
- `format_turns`: not on the current page. Current finals are formatted by default per `turn_is_formatted: true` — [AssemblyAI turn detection](https://www.assemblyai.com/docs/streaming/turn-detection)

**Languages**
- `assemblyai-stt-3-7-realtime-agent`, `assemblyai-stt-3-7-realtime` and `universal-3-6-pro` each "support 32 languages"; the page does not list them (VERIFIED) — [AssemblyAI streaming supported languages](https://www.assemblyai.com/docs/streaming/universal-3-pro/supported-languages)
- Vietnamese: listed among Universal-3.5 Pro Streaming's 18 code-switching languages; `u3-rt-pro` covers only en/es/de/fr/pt/it (SNIPPET) — [AssemblyAI real-time language FAQ](https://assemblyai.com/docs/faq/language-support-for-real-time-transcription); [AssemblyAI Vietnamese page](https://www.assemblyai.com/languages/vietnamese)

### Inferences
- AssemblyAI's pattern is "hold, don't retract": it prefers to delay the final (entity holds, incomplete-sentence holds) rather than emit a speculative end and retract it. It is the conservative counterpart to Flux.
- The repo note's open conflict on `end_of_turn_confidence_threshold` is now moot for new work: the parameter belongs to legacy models.
- For older reminiscence speakers, `max_accuracy` with a raised `max_turn_silence` (via `UpdateConfiguration`) is the closest AssemblyAI knob to "let them pause". This is a design inference.

### Gaps
- Whether `turn_order` increments for a resumption shortly after a final; the page says only that a new turn starts with `SpeechStarted`.
- Vietnamese in the 32-language list of the 3.6/3.7 models: not confirmed from a page I opened.
- No AssemblyAI false-cutoff rate on a public set.

## ElevenLabs Scribe realtime: commit strategies, VAD parameters, events, latency, Vietnamese

### Takeaway
Scribe realtime has no end-of-turn event in the Flux sense. It has *commits*: `manual` (default for all models; the client sends `commit:true`), `vad` (server commits after a silence threshold), and, new and only on `scribe_v3_live`, `turn_prediction` (server commits when a partial's `turn_probability` ≥ 0.9; VAD still commits on silence too). `scribe_v3_live` also attaches `turn_probability` to every partial under any strategy, so a manual-commit client can use it as an eager EoT signal. The project's current `scribe_v2_realtime` + `manual` setup gets none of this.

### Cited Findings
**Endpoint, strategies, parameters (VERIFIED)**
- `wss://api.elevenlabs.io/v1/speech-to-text/realtime`; `model_id` default `scribe_v2_realtime`, values `scribe_v2_realtime`, `scribe_v3_live`; `commit_strategy` default `manual`, values `manual`, `vad`, `turn_prediction`. Other parameters: `vad_threshold`, `vad_silence_threshold_secs`, `min_speech_duration_ms`, `min_silence_duration_ms`, `include_timestamps`, `include_language_detection`, `keyterms`, `no_verbatim`, `multilang_mode`, `diarize`, `filter_background_audio`, `keepalive_interval_ms` (500–10000), `enable_logging` (default true), `language_code`, `secondary_languages` — [ElevenLabs realtime STT API reference](https://elevenlabs.io/docs/api-reference/speech-to-text/v-1-speech-to-text-realtime)
- `turn_prediction` works only with `scribe_v3_live`; other models reject it with `invalid_request` and close the connection. Python/JS SDK `CommitStrategy` enums do not yet include it, so use the raw query parameter — [ElevenLabs transcripts and commit strategies](https://elevenlabs.io/docs/eleven-api/guides/how-to/speech-to-text/realtime/transcripts-and-commit-strategies)
- A search summary reports that the API reference schema text also says turn prediction is the default for turn-predicting models, conflicting with the guide's "manual for every model" (SNIPPET; the guide and the reference table I opened both say `manual`) — [ElevenLabs commit strategies guide](https://elevenlabs.io/docs/eleven-api/guides/how-to/speech-to-text/realtime/transcripts-and-commit-strategies)
- `partial_transcript` carries `turn_probability` on `scribe_v3_live` (example value 0.08), with every commit strategy. Under `turn_prediction` the server commits at `turn_probability` "0.9 or higher"; VAD stays active and also commits on the silence threshold. The VAD parameters apply to turn prediction the same way as to VAD — [ElevenLabs commit strategies guide](https://elevenlabs.io/docs/eleven-api/guides/how-to/speech-to-text/realtime/transcripts-and-commit-strategies)
- VAD parameter ranges: `vad_silence_threshold_secs` 0.192–3.0 on the server, 0.3–3.0 in the JS/React SDKs; `vad_threshold` defaults to 0.15 when `filter_background_audio=true` unless set. Example values (not defaults): 1.5 s, 0.4, 100 ms, 100 ms — [ElevenLabs commit strategies guide](https://elevenlabs.io/docs/eleven-api/guides/how-to/speech-to-text/realtime/transcripts-and-commit-strategies)
- Python SDK docstring ranges: `vad_silence_threshold_secs` 0.3–3.0, `vad_threshold` 0.1–0.9, `min_speech_duration_ms` 50–2000, `min_silence_duration_ms` 50–2000; `commit_strategy` defaults to MANUAL — [elevenlabs-python `realtime/scribe.py`](https://github.com/elevenlabs/elevenlabs-python/blob/main/src/elevenlabs/realtime/scribe.py) (VERIFIED via `gh api`)
- Server-side **defaults for the four VAD parameters are not documented** on the reference, the guide, the Python SDK or the AsyncAPI schema (`elevenlabs/packages` `scribe.asyncapi.yaml`, last commit 2026-11-23) (VERIFIED absence).

**Manual-commit behaviour (VERIFIED)**
- A commit "clear[s] the processed accumulated transcript and start[s] a new segment without losing context" (the page does not define "context"). Recommended commit cadence every 20–30 s; the model auto-commits after about 36 s of accumulated audio; commit in silence or at a logical turn point; several commits in quick succession "can degrade model performance" (a `commit_throttled` error exists; no limit stated); transcription starts after the first 2 s of audio; `previous_text` only on the first chunk and best under 50 characters; after a commit, keepalives return empty partials until new speech; a pause before a commit can repeat the latest partial — [ElevenLabs commit strategies guide](https://elevenlabs.io/docs/eleven-api/guides/how-to/speech-to-text/realtime/transcripts-and-commit-strategies); [API reference](https://elevenlabs.io/docs/api-reference/speech-to-text/v-1-speech-to-text-realtime)

**Server messages (VERIFIED)**
- `session_started`, `partial_transcript` ("may change"), `committed_transcript`, `committed_transcript_with_timestamps` (text, language_code, words), plus `diarized_transcript`, `speakers_merged`, `speaker_names`, entity/redaction/edit events, `warning`, and errors including `commit_throttled`, `insufficient_audio_activity`, `chunk_size_exceeded`, `session_time_limit_exceeded` — [ElevenLabs realtime STT API reference](https://elevenlabs.io/docs/api-reference/speech-to-text/v-1-speech-to-text-realtime)
- The JS SDK also types `final_transcript` ("sent once speech has settled… will not change, but the segment is not yet committed") and `final_transcript_with_timestamps`; the AsyncAPI schema has `max_tokens_to_recompute`. These are absent from the public API reference I opened — [elevenlabs-js `wrapper/realtime/connection.ts`](https://github.com/elevenlabs/elevenlabs-js/blob/main/src/wrapper/realtime/connection.ts) (VERIFIED via `gh api`)
- No message signals "user resumed after a commit"; there is no retraction event. A post-commit utterance simply produces new partials and a new committed segment (VERIFIED by absence across reference and guide).

**Latency and accuracy**
- Scribe v2 Realtime launched 11 Nov 2025: "transcribes speech in under 150 ms"; "93.5% accuracy across 30 commonly used European and Asian languages" on a FLEURS-based benchmark; 90 languages total (VERIFIED, vendor) — [Introducing Scribe v2 Realtime](https://elevenlabs.io/blog/introducing-scribe-v2-realtime)
- Scribe v3 Live claims "44% lower semantic WER than Scribe v2 Realtime on FLEURS"; turn prediction "uses the context of the conversation to estimate whether the speaker has finished their turn" and is the same detection ElevenAgents uses. No latency figure for v3 Live (VERIFIED) — [ElevenLabs STT capabilities](https://elevenlabs.io/docs/overview/capabilities/speech-to-text)

**Vietnamese**
- "Vietnamese (vie)" is in the Scribe language list and in the "Excellent (≤ 5% WER)" band, but that breakdown is explicitly for batch Scribe v2, not the realtime models (VERIFIED) — [ElevenLabs STT capabilities](https://elevenlabs.io/docs/overview/capabilities/speech-to-text)
- The realtime product page lists Vietnamese (SNIPPET) — [ElevenLabs realtime STT page](https://elevenlabs.io/realtime-speech-to-text)

**Project context (VERIFIED, repo)**
- `apps/web/src/lib/talk/scribe-stream.ts` connects with `model_id: "scribe_v2_realtime"` and `commit_strategy=manual`, listens for `partial_transcript` and `committed_transcript`, and flushes residual samples before sending the manual commit.

### Inferences
- With `scribe_v2_realtime`, the client is the turn detector. Scribe supplies only text (partials) and a commit acknowledgement, so the client's own VAD/turn model decides EoT, and a "resume after EoT" is invisible to Scribe.
- `scribe_v3_live` + `manual` + client reading `turn_probability` reproduces the Flux eager pattern: e.g. treat `turn_probability` crossing a lower client threshold as "eager", and only send `commit:true` at ≥ 0.9 or on the client's silence cap. This needs testing on Vietnamese and is a model switch with cost implications (owner approval needed per project memory).
- Because a commit clears the accumulated transcript, committing early (on an eager guess) is not reversible on the Scribe side. If the user resumes, the next segment is new text, and the client must concatenate committed segments itself. This argues for committing only on the client's *final* EoT and using partials for speculation.
- `turn_prediction` server-commits cannot be cancelled by the client, so it is a worse fit than manual + `turn_probability` for a cascade that wants speculative LLM starts with cancellation.

### Gaps
- Server defaults for `vad_silence_threshold_secs`, `vad_threshold`, `min_speech_duration_ms`, `min_silence_duration_ms`: undocumented everywhere I looked.
- Whether "without losing context" means acoustic or text context carries across commits.
- Exact `commit_throttled` limit; whether `final_transcript` is emitted by the public server or only typed in the SDK.
- Vietnamese realtime WER and `turn_probability` calibration on Vietnamese: no source.
- Latency for `scribe_v3_live` and time from end of speech to `committed_transcript`: no source.

## Kyutai Unmute: semantic VAD, pause-prediction heads, thresholds, flush trick, latency, interruptions

### Takeaway
Unmute's turn end comes from the STT itself: `kyutai/stt-1b-en_fr` (0.5 s delay) emits per-80 ms-frame pause probabilities from several heads. Unmute smooths head index 2 (the 2-second-pause head) and declares end of turn at > 0.6, then "flushes" the STT with silence so the last 0.5 s of words arrive in ~125 ms instead of 500 ms. Any new STT word while the bot is generating or speaking interrupts the bot; if the bot had said nothing, the two user fragments are merged into one user message for the LLM.

### Cited Findings
**Model and semantic VAD (VERIFIED)**
- `kyutai/stt-1b-en_fr`: English and French, ~1B parameters, 0.5 s delay, built-in semantic VAD. `kyutai/stt-2.6b-en`: English only, 2.5 s delay. An H100 processes 400 real-time streams — [delayed-streams-modeling README](https://github.com/kyutai-labs/delayed-streams-modeling)
- "Kyutai STT predicts not only the text but also the probability that the user is done talking"; "The delay for the pause prediction adapts based on the content and intonation"; semantic VAD is available in the Rust server only. L40S serves 64 connections at 3x real time — [Kyutai STT page](https://kyutai.org/stt)
- The VAD has several prediction heads, each predicting a pause of a given length: 0.5, 1.0, 2.0 and 3.0 s; lower indices are more aggressive; "In Unmute, we use 2.0 seconds = index 2". The example mic script fires at `prs[2] > 0.5` — [`scripts/stt_from_mic_rust_server.py`](https://github.com/kyutai-labs/delayed-streams-modeling/blob/main/scripts/stt_from_mic_rust_server.py)

**Unmute thresholds and flow (VERIFIED from source, `unmute_handler.py` last changed 2025-06-25 per GitHub API)**
- Frames: 24 kHz, 1920 samples per frame = 80 ms; `STT_DELAY_SEC = 0.5` — [`unmute/kyutai_constants.py`](https://github.com/kyutai-labs/unmute/blob/main/unmute/kyutai_constants.py). (This settles the conflict in third-party mirrors claiming 2.5 s for Unmute.)
- `pause_prediction` = exponential moving average (attack 0.01, release 0.01, initial 1.0) of `prs[2]` from each STT Step message; the first 12 steps (~0.96 s) are ignored because the prediction "is all over the place" — [`unmute/stt/speech_to_text.py`](https://github.com/kyutai-labs/unmute/blob/main/unmute/stt/speech_to_text.py)
- End of turn: `determine_pause()` returns true when state is `user_speaking` and `pause_prediction > 0.6`. Unmute then emits `input_audio_buffer.speech_stopped`, sends `ceil(0.5/0.08)+1 = 8` zero frames (640 ms of silence) to the STT, waits until the STT clock passes the flush end, logs the flush RTF, and only then starts the LLM — [`unmute/unmute_handler.py`](https://github.com/kyutai-labs/unmute/blob/main/unmute/unmute_handler.py)
- On each first word of a new user message, Unmute forces `pause_prediction = 0.0` so it does not stop "after the first word if the VAD didn't have time to react" — [`unmute_handler.py`](https://github.com/kyutai-labs/unmute/blob/main/unmute/unmute_handler.py)
- Long silence: after `USER_SILENCE_TIMEOUT = 7.0` s, Unmute inserts a "..." user marker, which triggers a bot response (re-engagement) — [`unmute_handler.py`](https://github.com/kyutai-labs/unmute/blob/main/unmute/unmute_handler.py); [`unmute/llm/llm_utils.py`](https://github.com/kyutai-labs/unmute/blob/main/unmute/llm/llm_utils.py)
- Flush trick, Kyutai's own account: after the VAD fires "we have to wait an additional 500ms (the delay of the STT model)"; "The server runs at around 4x real time, so it can process this audio in around 125ms = 500ms/4" — [Kyutai STT page](https://kyutai.org/stt)
- Published latency: TTS latency "decreases from ~750ms when running everything on a single L40S GPU to around ~450ms on Unmute.sh" — [Unmute README](https://github.com/kyutai-labs/unmute). No end-of-turn latency distribution or false-cutoff rate is published.

**Interruptions and resumption (VERIFIED from source)**
- `_generate_response()` appends an empty assistant message at once, so `conversation_state()` becomes `bot_speaking` as soon as the LLM is requested, before any audio — [`unmute_handler.py`](https://github.com/kyutai-labs/unmute/blob/main/unmute/unmute_handler.py); [`unmute/llm/chatbot.py`](https://github.com/kyutai-labs/unmute/blob/main/unmute/llm/chatbot.py)
- In `bot_speaking`, any non-empty STT word triggers "STT-based interruption". Separately, `pause_prediction < 0.4` triggers "Interruption by STT-VAD", but only after `UNINTERRUPTIBLE_BY_VAD_TIME_SEC = 3` s of received audio, because at start-up the STT "sometimes hears a bit of the TTS audio". "A word from the ASR can still interrupt the bot." — [`unmute_handler.py`](https://github.com/kyutai-labs/unmute/blob/main/unmute/unmute_handler.py)
- `interrupt_bot()` appends an em-dash `—` to the assistant message, clears the output queues, emits `UnmuteInterruptedByVAD`, and cancels the `tts` and `llm` tasks — [`unmute_handler.py`](https://github.com/kyutai-labs/unmute/blob/main/unmute/unmute_handler.py)
- Before each LLM call, `preprocess_messages_for_llm` drops assistant messages that are empty or only `—`, strips a trailing `—`, and merges consecutive same-role messages. So a user who resumes before the bot said anything ends up with one merged user message; if the bot had spoken some words, the partial reply stays in context (without the dash) — [`unmute/llm/llm_utils.py`](https://github.com/kyutai-labs/unmute/blob/main/unmute/llm/llm_utils.py)

### Inferences
- Unmute has no eager stage: one threshold (0.6 on a smoothed 2-second-pause head) and one commit. Its "resume after EoT" handling is all barge-in: cancel LLM and TTS, and let history merging turn the fragments back into one user turn when nothing was spoken.
- The merge-on-empty-reply rule is the cheapest correct handling of "false EoT then resume", and it is provider-independent.
- The 3-second VAD-uninterruptible window is an echo workaround, not a turn-taking principle. Word-based interruption stays live throughout.
- Kyutai STT covers only English and French, so for Vietnamese it is a pattern source, not a candidate model.

### Gaps
- How the pause heads were trained and their calibration: not published in the sources I opened (the DSM preprint, arXiv 2509.08753, was not read).
- Measured Unmute end-of-turn latency and false-cutoff rate: none published.

## How a client should handle a user who resumes after an (eager) end-of-turn

### Takeaway
The four systems give one consistent recipe. (1) Separate a cheap *speculative* end from an expensive *committed* end. (2) Key every speculative LLM/TTS job to a turn id plus the exact transcript it used. (3) On resumption before the user has heard anything, cancel silently and merge the fragments into one user turn. (4) Once audio has played, treat it as barge-in: stop playback, keep what was actually spoken, and start a new turn. Flux is the only one that signals case (3) for you; with Scribe and AssemblyAI the client must detect it.

### Cited Findings
- Flux: resumption after EagerEndOfTurn arrives as `TurnResumed` within the same turn; cancel the draft and wait; EndOfTurn's transcript equals the last eager transcript, so a draft built on it is reusable as-is — [Deepgram Flux state page](https://developers.deepgram.com/docs/flux/state); [Deepgram eager EoT guide](https://developers.deepgram.com/docs/flux/voice-agent-eager-eot)
- Flux: resumption after EndOfTurn is a new turn (`turn_index` incremented, new `StartOfTurn`), and Deepgram recommends `StartOfTurn` as the barge-in trigger — [Deepgram Flux state page](https://developers.deepgram.com/docs/flux/state)
- AssemblyAI: no retraction; the model holds the turn open on incomplete text or trailing entities until `max_turn_silence`; resumption after a final is a new turn starting with `SpeechStarted`; `ForceEndpoint` lets the client end a turn itself — [AssemblyAI turn detection](https://www.assemblyai.com/docs/streaming/turn-detection)
- ElevenLabs Scribe: commits are irreversible segment boundaries; there is no resumption signal; `scribe_v3_live` partials carry `turn_probability` for client-side decisions under `manual` — [ElevenLabs commit strategies guide](https://elevenlabs.io/docs/eleven-api/guides/how-to/speech-to-text/realtime/transcripts-and-commit-strategies)
- Unmute: any user word after EoT interrupts and cancels LLM+TTS; empty or dash-only assistant turns are dropped and adjacent user turns merged — [`unmute_handler.py`](https://github.com/kyutai-labs/unmute/blob/main/unmute/unmute_handler.py); [`llm_utils.py`](https://github.com/kyutai-labs/unmute/blob/main/unmute/llm/llm_utils.py)

### Inferences
Suggested client state machine for this project's Scribe-based cascade, combining the best parts (design inference, untested):
1. `LISTENING` → on first partial text: `USER_SPEAKING` (turn id N).
2. `USER_SPEAKING` → eager signal (client turn model, or `turn_probability` ≥ an eager threshold if on `scribe_v3_live`) → `SPECULATING`: start LLM (and optionally TTS synthesis, not playback) keyed by (N, partial text). Do **not** send `commit:true` yet.
3. `SPECULATING` → new partial text that changes the transcript → `USER_SPEAKING` (Flux's TurnResumed): cancel LLM/TTS for (N, old text); keep turn id N.
4. `SPECULATING` → final signal (client silence cap, or `turn_probability` ≥ 0.9) → send `commit:true`; on `committed_transcript`, if its normalised text equals the speculated text, reuse the draft (Flux invariant); else regenerate. → `RESPONDING`.
5. `RESPONDING` before first audio frame plays → user speech: cancel, drop the empty assistant message, merge the new speech into user turn N (Unmute rule). After audio has played → barge-in: stop playback, truncate the assistant message to what was heard, open turn N+1.
6. Track the eager→resumed ratio (Deepgram's tuning metric) and the extra LLM calls (expect up to +50–70% per Deepgram).
- For a memorial use case with slow, pausing speakers, prefer Flux's "high reliability" style settings (higher final threshold, 7–8 s timeout) or AssemblyAI's hold-on-incomplete behaviour for the *final* decision, and use the eager path only for latency. That keeps false cutoffs low without paying full latency.

### Gaps
- No source measures how often eager speculation is wasted on Vietnamese or on older speakers.
- No vendor documents an "undo commit" for Scribe or a retraction for AssemblyAI finals; the merge rule must be client-side.
