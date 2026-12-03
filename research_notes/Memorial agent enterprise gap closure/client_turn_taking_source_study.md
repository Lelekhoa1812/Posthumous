# Browser-side turn-taking: open-source voice clients vs our hands-free client

Status: code-reading study. No downloaded code was executed. Values are quoted from source as read on 2026-12-03.
Method: shallow clones (`gh repo clone -- --depth 1`) into `/private/tmp/claude-502/-Users-liamle-Downloads-projects-posthumous/7be6184d-fd19-449e-9e04-121d58fb6bf7/scratchpad/re-src/`. Paths below are relative to that folder unless stated otherwise. Our client is under `/Users/liamle/Downloads/projects/posthumous/apps/web/src/`.

## 0. Sources and revisions

| Repo | Commit read | Notes |
|---|---|---|
| kyutai-labs/unmute | e348e567c7020d40020412024f7aa03c38a3bc3e | Browser client has no VAD. Turn logic is server-side (`unmute/unmute/unmute_handler.py`). |
| pipecat-ai/pipecat-client-web | b3a53aec818a2ef07d516a393df4fcd7b4b20549 | Client-side RTVI event handling. No mic constraints in this repo. |
| pipecat-ai/pipecat (server turn logic) | 99fe927539455101d7f5e73a978173771e244073 | `src/pipecat/turns/`, `src/pipecat/audio/vad/`, `src/pipecat/audio/turn/smart_turn/`. |
| pipecat-ai/smart-turn | 4e12f2bbef04e47c348836f57100885f6973a5ae | Model README, `inference.py`, `audio_utils.py`. |
| livekit/agents | 7f7dafb43b65cd1dfbfb030382517fab6bf09504 | `livekit-agents/livekit/agents/voice/`, `livekit-plugins/livekit-plugins-turn-detector/`. |
| openai/openai-realtime-console | ab8b8f5852b47ec1b9ef73bf566851d0eeafddbb | Thin Vite/React demo. Mic call is a bare `getUserMedia({audio:true})`. |
| openai/openai-realtime-agents | 94c9e9116b581052655cff7b756cc5e02771cda1 | Next.js demo. Sets server VAD values in session config. |
| openai/openai-realtime-api-beta | cloned, HEAD not recorded | Client SDK: `lib/client.js`, `lib/conversation.js`. Holds the `conversation.item.truncate` logic. |
| openai/openai-agents-js | cloned, HEAD not recorded | `packages/agents-realtime/src/openaiRealtimeWebsocket.ts`. Holds the truncation and interrupt logic used by the agents SDK. |

Not verified (could not read the source in these repos):
- Pipecat client getUserMedia constraints. These sit in the transport packages (Daily, SmallWebRTC, etc.), which are not in the cloned repo.
- LiveKit per-language end-of-turn thresholds. They come from `languages.json` on Hugging Face, not from the repo.
- OpenAI console's `WavStreamPlayer` or audio worklet. The console repo has no such file in this revision.
- OpenAI `semantic_vad` `eagerness` default. The SDK type allows `'auto' | 'low' | 'medium' | 'high'`, but I did not find the server default in source.
- Any runtime behaviour. Nothing was run. All numbers are from code, not measured latency.

---

## 1. Kyutai Unmute (`kyutai-labs/unmute`)

### 1.1 Where turn-taking lives
- The browser sends mic audio as Opus packets with `input_audio_buffer.append` (`frontend/src/app/Unmute.tsx:95-106`). It does no voice-activity detection. `grep` for `vad` in `frontend/src` finds only the event name `unmute.interrupted_by_vad` in an ignore list (`Unmute.tsx:213`).
- Interruption, end-of-turn and "user silence" decisions are made on the server in `unmute/unmute/unmute_handler.py`.

### 1.2 Server-side values (`unmute/unmute/unmute_handler.py`, `unmute/kyutai_constants.py`)
- `SAMPLE_RATE = 24000`, `SAMPLES_PER_FRAME = 1920`, `FRAME_TIME_SEC = 0.08`, `STT_DELAY_SEC = 0.5` (`kyutai_constants.py:36-40`).
- `USER_SILENCE_TIMEOUT = 7.0` (`unmute_handler.py:57`).
- `UNINTERRUPTIBLE_BY_VAD_TIME_SEC = 3` with the comment "For this much time, the VAD does not interrupt the bot" (`unmute_handler.py:60-65`). The timer is `audio_received_sec()`, i.e. seconds of input audio received by the handler (`unmute_handler.py:274-278`), not a wall-clock call timer.
- End of user turn: `determine_pause()` returns true when `stt.pause_prediction.value > 0.6` and the conversation state is `user_speaking` (`unmute_handler.py:387`).
- On each pause, the server pushes `delay_sec` worth of zero frames to flush the STT, using `num_frames = ceil(stt.delay_sec / FRAME_TIME_SEC) + 1` (`unmute_handler.py:344-352`).
- Interruption by VAD (`unmute_handler.py:353-358`): `stt.pause_prediction.value < 0.4` AND `self.audio_received_sec() > UNINTERRUPTIBLE_BY_VAD_TIME_SEC` (line 355) while `bot_speaking`. This is the only path with the 3 s guard.
- Interruption by STT text (`unmute_handler.py:455-458`): any non-empty STT delta while `bot_speaking` calls `interrupt_bot()` immediately. There is no time guard on this path. The code also skips empty text, with the comment that empty messages "can trigger a pause even if the user hasn't started speaking" (around line 449-452).
- When the STT path interrupts, the handler sets `stt.pause_prediction.value = 0.0` for the new message so the bot does not stop after the first word (around line 463-465).
- `interrupt_bot()` (`unmute_handler.py:583-606`) appends `INTERRUPTION_CHAR` (an em dash, `"—"`, per `useAudioVisualizerCircle.ts:13`) to the assistant message in chat history, clears the output queue, pushes one frame of silence to flush Opus, and emits `UnmuteInterruptedByVAD`. It does not send a played-position value.

### 1.3 Client playback buffer (`frontend/public/audio-output-processor.js`)
- `frameSize = asSamples(80)`, `initialBufferSamples = 1 * frameSize` (80 ms before first playback) (lines 22-25).
- `partialBufferSamples = asSamples(10)` (10 ms extra before resuming after underrun) (line 28).
- `maxBufferSamples = asSamples(30 * 1000)` (30 s cap; `DEFAULT_MAX_BUFFER_MS`, line 11, 31). When exceeded, the oldest samples are dropped back to `initial + partial` (lines 61-86).
- Increments on underrun: `partialBufferIncrement = asSamples(5)`, capped at `asSamples(80)` (lines 33-34). On underrun the processor fades out with `(out_idx - i) / out_idx` and goes back to `started = false` to refill (lines ~ 200-216).
- Start fade-in: first output block is multiplied by `i / out_idx` (`firstOut`).
- Quirk, not verified by running: in `process()` the line `anyAudio = anyAudio || output.some(function (x) { x > 1e-4 || x < -1e-4; });` (lines 199-202) passes a callback with no `return`, so `some` returns `undefined`. `anyAudio` therefore stays falsy and the "end-of-turn padding is not an underrun" branch never runs. Worth a look if we copy this pattern.
- Decoder: `bufferLength: (960 * sampleRate) / 24000` (= 40 ms at 24 kHz), `decoderSampleRate: 24000` (`frontend/src/app/useAudioProcessor.ts:72-76`).

### 1.4 Mic constraints
- Uplink recorder (`useAudioProcessor.ts:84-92`): `echoCancellation: true, noiseSuppression: false, autoGainControl: true, channelCount: 1`. Opus encoder 24 kHz, 20 ms frames.
- Mic access probe (`useMicrophoneAccess.ts:13-19`): `channelCount: 1, echoCancellation: true, autoGainControl: true, noiseSuppression: true`.
- The two settings differ. The uplink that goes to STT turns noise suppression off.

### 1.5 Interruption-related client behaviour
- `Unmute.tsx` ignores `input_audio_buffer.speech_started` and `speech_stopped` for UI purposes (lines 209-212). Chat history is updated from `conversation.item.input_audio_transcription.delta` and `response.text.delta` (lines ~ 150-170).
- No client-side truncation of audio or text. The visual "interruption" is the em-dash message from the server.

---

## 2. Pipecat (`pipecat-ai/pipecat-client-web`, `pipecat-ai/pipecat`, `pipecat-ai/smart-turn`)

### 2.1 Client (`pipecat-client-web`)
- No `echoCancellation` / `noiseSuppression` / `autoGainControl` strings anywhere in the repo (grep). Mic constraints are a transport concern (not verified here).
- Backchannel is a first-class input type: `UserInputType` includes `backchannel` ("a short acknowledgment the user said while the bot talked, such as 'mhm'. It doesn't interrupt the bot or reach the LLM.") (`client-js/rtvi/messages.ts:232-239`).
- Speech cursor: `markSpeechCursorInterrupted()` leaves unvoiced text unspoken and flags all parts final, so the next bot output opens a new message (`client-react/src/conversation/conversationActions.ts:434-490`). `snapSpeechCursorToEnd()` marks everything spoken on a normal turn end (same file, lines 430-462).
- Event wiring: `BotInterrupted` (`useConversationEventWiring.ts:392-407`) calls `markSpeechCursorInterrupted`. The RTVI spec says "A client should drop the bot's text that hadn't been spoken yet" (`client-js/rtvi/spec/2.4.0/rtvi.asyncapi.json`, `bot_interrupted` summary).

### 2.2 VAD defaults (`src/pipecat/audio/vad/vad_analyzer.py:25-28`, `VADParams` at 47-60)
- `VAD_CONFIDENCE = 0.7`, `VAD_START_SECS = 0.2`, `VAD_STOP_SECS = 0.2`, `VAD_MIN_VOLUME = 0.6`.
- Silero window: `num_frames_required()` returns 512 at 16 kHz (`audio/vad/silero.py:216-222`), i.e. 32 ms.
- Silero model reset (`silero.py:23-37`): reset interval 2.0 s; reset only after 5 consecutive windows (about 160 ms) with confidence below 0.1. Rationale: the recurrent state can under-report speech after music or long silence.

### 2.3 Turn start and stop (`src/pipecat/turns/`)
- Default start strategies: `[VADUserTurnStartStrategy(), TranscriptionUserTurnStartStrategy()]` (`turns/user_turn_strategies.py:417`).
- `MinWordsUserTurnStartStrategy` (`turns/user_start/min_words_user_turn_start_strategy.py`): `use_interim=True` default (line 35). The rule is `min_words = self._min_words if self._bot_speaking else 1` (line 102), so the word threshold only applies while the bot is speaking. This is the barge-in rule.
- Speech-timeout stop: `user_speech_timeout: float = 0.6` (`turns/user_stop/speech_timeout_user_turn_stop_strategy.py:52`).
- Smart Turn analyzer (`audio/turn/smart_turn/base_smart_turn.py`): `STOP_SECS = 3` (line 27), `PRE_SPEECH_MS = 500` (28), `MAX_DURATION_SECONDS = 8` (29). `append_audio` returns COMPLETE only when silence reaches `stop_ms` (lines 128-135). `turns/user_stop/turn_analyzer_user_turn_stop_strategy.py:206-212` calls `analyze_end_of_turn()` only on COMPLETE. From the code path, the default batch model therefore runs after up to 3 s of silence. I did not find a separate invocation at VAD stop in this path (code-path reading only).
- Eager end-of-turn: `turns/eager_end_of_turn_mixin.py` (adds eager signalling for STT services that predict it).

### 2.4 Smart Turn v3 model (`pipecat-ai/smart-turn`)
- Input: 16 kHz mono; up to 8 s; short input is zero-padded at the beginning (`README.md` lines 88-94). `audio_utils.py` keeps the last 8 s.
- `inference.py`: `WhisperFeatureExtractor(chunk_length=8)`, `sampling_rate=16000`, `padding="max_length"`, `max_length=8*16000`. `probability = outputs[0][0].item()`, `prediction = 1 if probability > 0.5 else 0` (lines 16, 39-58).
- README claims CPU inference "in as little as 10ms on some CPUs, and under 100ms on most cloud instances", and "around 65ms on a standard 1x instance" with `LocalSmartTurnAnalyzerV3` (lines 18, 80). These are the author's numbers, not verified here.
- CPU model 8 MB int8; GPU 32 MB fp32 (README lines 20-22).

### 2.5 Interruption flags
- `enable_interruptions` is a per-turn decision: `turns/types.py:60-66`, `turns/user_start/base_user_turn_start_strategy.py:40, 69, 91`. Default `True`.
- `llm_response_universal.py:1524, 1567, 1575` gate interruption handling on `params.enable_interruptions`.

---

## 3. LiveKit Agents (`livekit/agents`, turn detector plugin)

### 3.1 Endpointing and interruption defaults (`livekit-agents/livekit/agents/voice/turn.py`)
- `_ENDPOINTING_DEFAULTS` (lines 148-154): `mode: "fixed"`, `min_delay: 0.5`, `max_delay: 3.0`, `alpha: 0.9`.
- `_STREAMING_ENDPOINTING_DEFAULTS` (lines 156-162): `mode: "fixed"`, `min_delay: 0.3`, `max_delay: 2.5`, `alpha: 0.9`.
- `_INTERRUPTION_DEFAULTS` (lines 205-213): `enabled: True`, `discard_audio_if_uninterruptible: True`, `min_duration: 0.5`, `min_words: 0`, `resume_false_interruption: True`, `false_interruption_timeout: 2.0`, `backchannel_boundary: (1.0, 1.0)`.
- Interruption mode values: `"adaptive"` (ML) or `"vad"`. Absent means auto-detect (`turn.py:171-172`).
- `backchannel_boundary` suppresses overlapping speech the adaptive detector calls a backchannel, for 1.0 s near the start and end of each agent turn (`turn.py:197-204`).
- Preemptive generation (`turn.py:238-241`): `enabled: True`, `preemptive_tts: False`. Only the LLM runs ahead of end-of-turn by default.

### 3.2 Interruption checks (`livekit-agents/livekit/agents/voice/agent_activity.py`)
- Min words, STT path (lines 2686-2700): `if interruption_options["min_words"] > 0`, count words in `_current_transcript` and return if fewer.
- Min duration, VAD path (line 2816): `active_speech = ev.speech_duration >= interruption["min_duration"]`.
- False-interruption timer (lines 2884-2895): after an interruption that follows end of speech, start a timer of `false_interruption_timeout`.
- Resume condition (lines 5566-5575): `resume_false_interruption and false_interruption_timeout is not None and output.audio_enabled and output.audio and output.audio.can_pause`. So LiveKit pauses playout (it does not cancel it) when the audio sink supports pause.

### 3.3 End-of-turn model (`audio_recognition.py` and `livekit-plugins-turn-detector`)
- Model: `HG_MODEL = "livekit/turn-detector"`; English revision `v1.2.2-en`; multilingual `v0.4.1-intl`; ONNX `model_q8.onnx` (`models.py:4-8`).
- Context: `MAX_HISTORY_TURNS = 6`, `MAX_HISTORY_TOKENS = 128` (`base.py:25-26`).
- Decision (`audio_recognition.py:1786-1796`): if `end_of_turn_probability < unlikely_threshold`, set `endpointing_delay = self._endpointing.max_delay`. Otherwise the turn ends after `min_delay`.
- The threshold is per language from `languages.json` (`base.py:240-258`). The values are not in the repo (not verified).

### 3.4 Plugin wiring
- `EOUModelBase.predict_end_of_turn` takes the last 6 turns (`base.py:264-297`). The score returned is `eou_probability`.

---

## 4. OpenAI realtime (`openai-realtime-console`, `openai-realtime-agents`, `openai-realtime-api-beta`, `openai-agents-js`)

### 4.1 Client VAD defaults and session config
- `openai-realtime-api-beta/lib/client.js:216-219`: `defaultServerVadConfig = { type: 'server_vad', threshold: 0.5, prefix_padding_ms: 300, silence_duration_ms: 200 }`.
- `openai-realtime-agents/src/app/App.tsx:265-270`: `server_vad`, `threshold: 0.9`, `prefix_padding_ms: 300`, `silence_duration_ms: 500`, `create_response: true`. Push-to-talk sets `turn_detection: null` (lines 260-263).
- `openai-agents-js/packages/agents-realtime/src/openaiRealtimeBase.ts:76-85`: the default turn detection is `{ type: 'semantic_vad' }`. Eagerness is typed as `'auto' | 'low' | 'medium' | 'high'` (`clientMessages.ts:76-81`). The SDK default for eagerness is not shown in source here.
- Transcription default in agents-js: `gpt-4o-mini-transcribe` (`openaiRealtimeBase.ts:81`). Format `audio/pcm` at 24 kHz.

### 4.2 Barge-in and truncation
- Client SDK (`openai-realtime-api-beta/lib/client.js`):
  - `server.input_audio_buffer.speech_started` triggers `conversation.interrupted` (lines 321-324).
  - `cancelResponse(id, sampleCount)` (lines 606-640): sends `response.cancel`, then `conversation.item.truncate` with `item_id`, `content_index` (the audio part index), and `audio_end_ms: Math.floor((sampleCount / this.conversation.defaultFrequency) * 1000)` (lines 633-638). The caller supplies `sampleCount` from its own playback position.
- Agents SDK (`openai-agents-js/packages/agents-realtime/src/openaiRealtimeWebsocket.ts`):
  - `_interrupt(elapsedTime, cancelOngoingResponse=true)` (lines 745-770): returns if `elapsedTime < 0`; cancels the response first; computes `audio_end_ms = Math.max(0, Math.floor(Math.min(elapsedTime, length)))` where `length = this._audioLengthMs` (line 752-753); emits `audio_interrupted`; skips the truncate event when `#audioGenerationDone && elapsedTime >= length` (fully played, so the transcript is kept); otherwise sends `conversation.item.truncate` (lines 762-766).
  - `_audioLengthMs` is accumulated from received PCM bytes (`buff.byteLength / 2 / rate * 1000`, lines 461-465).
- Conversation state (`openai-realtime-api-beta/lib/conversation.js:120-141`): `speech_started` and `speech_stopped` carry `audio_start_ms` and `audio_end_ms`; the user audio slice is cut from the input buffer by those offsets.
- Console (`openai-realtime-console/client/components/App.jsx:29-31`): `getUserMedia({ audio: true })`. No constraints. The console sends this track into WebRTC and does not run its own VAD.

### 4.3 Playback
- `WavStreamPlayer` and any worklet: not in these repos at this revision (not verified).

---

## 5. Our client (`/Users/liamle/Downloads/projects/posthumous/apps/web/src/`)

### 5.1 Values in `lib/talk/endpoint.ts`
- `SPEECH_PROB = 0.6` (line 12); `HOVER_PROB = 0.3` (14).
- `ONSET_MS = 120` (16); `BARGE_IN_MS = 300` (18); `BLIP_MS = 250`, `BLIP_FRAMES = 2` (20-21).
- `SILENCE_END_MS = 1500` (26); `HESITANT_END_MS = 2800` (28); `CANDIDATE_MS = 400` (33); `INCOMPLETE_END_MS = 5000` (38).
- `SHORT_UTTERANCE_MS = 1500` (40); `HESITATION_FRAMES = 2` (42); `MAX_UTTERANCE_MS = 60_000` (44).
- Barge-in branch: while `agentSpeaking`, the onset requirement is `BARGE_IN_MS` (lines 143-145). On reaching it, `bargeIn` is emitted (156-158) with no blip or volume check. The `BLIP` rule only applies in `finish()` (line 209), i.e. after a turn ends, not on barge-in.
- `agentPositionMs` (line 161) is `agentBaseMs + (tMs - agentStartMs)`. `agentBaseMs` is `event.positionMs ?? 0` (line 105).
- End window (`endWindowMs`, 199-204): verdict "incomplete" gives 5000 ms; otherwise `short || hesitant` gives 2800 ms; else 1500 ms.
- Verdict handling (`verdictFor`, 120-125): applies only if the state is `trailing-silence`, `candidateSent` is true and no verdict yet. `complete` ends the turn at `max(tMs, lastVoicedMs)` with reason `"model"`.

### 5.2 `lib/talk/voice-detector.ts`
- `VAD_SAMPLE_RATE = 16_000` (9), `VAD_FRAME_SAMPLES = 512` (10), `VAD_FRAME_MS = 32` (11).
- `MicVAD.new({ model: "v5", processorType: "auto", startOnLoad: false, ortConfig: numThreads = 1, getStream: stream, pauseStream: no-op, resumeStream: stream, onFrameProcessed })` (lines 33-54). `onSpeechStart`, `onSpeechEnd` and `onVADMisfire` are no-ops.
- Verified in `node_modules/@ricky0123/vad-web` (v0.0.31, `dist/real-time-vad.js:366-367`): `frameSamples = model === "legacy" ? 1536 : 512` and `msPerFrame = frameSamples / 16`. With `model: "v5"` the frame is 512 samples, 32 ms, as our constants assume.
- The library's internal state machine still runs with its defaults, which we do not override: `positiveSpeechThreshold: 0.3`, `negativeSpeechThreshold: 0.25`, `preSpeechPadMs: 800`, `redemptionMs: 1400`, `minSpeechMs: 400` (`dist/frame-processor.js:11-15`). We ignore its speech events, so these have no effect on our turns. We use the raw `isSpeech` probability only.

### 5.3 `lib/talk/smart-turn.ts`
- `SMART_TURN_SECONDS = 8` (34), `SMART_TURN_THRESHOLD = 0.5` (39): same as `inference.py:58`.
- `lastSeconds()` zero-pads at the beginning (56-64): same as pipecat.
- Features and session call match `inference.py` (see header comment lines 5-23). Output is treated as a probability with `isTurnComplete = p > 0.5` (51-53).
- The model is loaded once per page with `executionProviders: ["wasm"]` and `numThreads = 1` (lines 262-281). Predictions are serialised through a promise queue (283-301).

### 5.4 `components/talk/use-hands-free.ts`
- `PRE_ROLL_MS = 300` (12), `TAIL_MS = 400` (14), `HISTORY_MS = 1000` (16), `MAX_TURN_SAMPLES = 60 * 16000` (18).
- Judge (`judgeTurn`, 156-171): on `endCandidate`, runs `predictComplete()` on the last 8 s of the recording; the verdict goes back as `turnVerdict`. A model failure or late answer is ignored, and the fixed windows apply.
- `speechStart` (175-177): recording starts at `startMs - PRE_ROLL_MS`.
- `turnEnded` (182-186): frames up to `endMs + TAIL_MS` are sent to `/api/v1/talk/{id}/transcribe` as WAV (113-149, 127-131).
- `bargeIn` (180-181): calls `latest.current.onBargeIn()`. The `agentPositionMs` in the output is ignored here.
- Mic (251-253): `getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })`.
- `agentSpeaking` is pushed into the machine as `agentSpeakingStart` without `positionMs` (203, 299-304), so `agentBaseMs` is always 0.
- Hold-to-talk mute (224-232) resets the machine.

### 5.5 `components/talk/talk-room.tsx` (playback and barge-in)
- `agentSpeaking: speaking !== null` (line 152); `onBargeIn: () => bargeIn()` (154).
- `stopVoice()` (234-240): bumps `voiceRun`, calls `audioPlayer.current?.pause()`, resolves any pending wait, clears `speaking`. It does not notify the server.
- `bargeIn()` (253-257): `stopVoice()` and marks the line `interrupted` in UI state. No playback position, no `/cancel` call, and no resume.
- Playback (`playAnswer`, 312-368): one `HTMLAudioElement`. Each SPEAK line is split into sentence groups. Each group is fetched as a full blob (`clipFor`, 267-291, `response.blob()` at 281). The next group is prefetched (336-337). Gap between groups is `x-gap-after-ms`, clamped to 1000 ms (280).
- `player.play()` is awaited (351). The `ended` event advances the queue (339-347, 360).
- Turn cancel (`stopTurn`, 370-379) calls `/cancel` on the server. Barge-in does not.

### 5.6 `lib/talk/conversation-metrics.ts`
- Scripted-frame metrics only. Thresholds (lines 52-113): `EOT_P50_MAX_MS = SILENCE_END_MS + 2*FRAME_MS`; `VERDICT_EOT_P50_MAX_MS = 800`; `VERDICT_EOT_P95_MAX_MS = 1000`; `FALSE_CUT_RATE_MAX = 0`; `BARGE_IN_REACTION_MAX_MS = 400`; `BACKCHANNEL_IGNORED_MIN = 1`; `NOISE_FALSE_START_MAX = 0`.
- The file says the simulated judge adds about 300 ms (`SIMULATED_JUDGE_DELAY_MS` in the test). The real browser judge time is not measured anywhere I could find.

---

## 6. Gap table

| # | Technique | What they do (value, source) | What we do (value, our file:line) | Gap and recommended change |
|---|---|---|---|---|
| 1 | Barge-in confirmation and duration | LiveKit: `min_duration` 0.5 s and optional `min_words` (turn.py:185-190, 208-210; agent_activity.py:2816). Pipecat: `MinWords` applies only while bot speaks (min_words strategy:102). Unmute: VAD path needs `pause_prediction < 0.4` after 3 s (unmute_handler.py:354-355); STT text interrupts at once (457-458). | `BARGE_IN_MS = 300` on VAD alone (endpoint.ts:18, 143-158). No blip check, no volume check, no transcript check. | Biggest gap. A 300 ms cough or door can cut the memorial's voice. Recommend: raise barge-in onset to about 500 ms (LiveKit default) and add the blip rule to barge-in. Consider confirming with a short partial transcript before stopping playback. Test against the `barge-in` and `backchannel` scenarios in conversation-metrics.ts. |
| 2 | Uninterruptible window at playback start | Unmute: `UNINTERRUPTIBLE_BY_VAD_TIME_SEC = 3`, measured on received input audio, applied to VAD interruption only (unmute_handler.py:65, 355). LiveKit: `discard_audio_if_uninterruptible: True` (turn.py:208). | None. Barge-in is armed from the first sample of each agent sentence (use-hands-free.ts:298-304; talk-room.tsx:152). | Echo from the speaker can trigger barge-in right at playback start, before AEC converges. Recommend a short grace (for example 1000-1500 ms after `agentSpeakingStart`) or a higher threshold during that window. Measure with real speakers. |
| 3 | Resume after false interruption | LiveKit: `resume_false_interruption: True`, `false_interruption_timeout: 2.0` (turn.py:210-212). Resume only when the sink can pause (agent_activity.py:5566-5575). | `stopVoice()` pauses and the line is marked `interrupted` for good (talk-room.tsx:233-240, 253-257). No resume. | Any cough or aside ends the memorial's answer. Recommend: on barge-in, pause (`player.pause()` keeps `currentTime`) rather than stop. Resume if no transcript arrives within about 2 s. Keep the line unmarked until the user's turn is confirmed. |
| 4 | Truncation to the played position | OpenAI beta: `conversation.item.truncate` with `audio_end_ms = floor(sampleCount / defaultFrequency * 1000)` (client.js:633-638). Agents SDK: clamps `elapsedTime` to received audio length, skips truncation when fully played (openaiRealtimeWebsocket.ts:752-766). Pipecat client: unvoiced text stays unspoken (conversationActions.ts:477-490). | Playback position is never read (no `audio.currentTime`). `agentPositionMs` is computed (endpoint.ts:161) and dropped (use-hands-free.ts:180-181). No `/cancel` or played-length call on barge-in (talk-room.tsx:253-257). The whole interrupted line is marked (talk-room.tsx:256). | The model cannot know what the user heard, and the UI marks the whole line. Recommend: at barge-in read `audio.currentTime` plus offset of completed clips, send played seconds to the server with the next turn (or a cancel call), and mark only the unheard sentences. Server-side handling not checked in this study. |
| 5 | Fixed end-of-turn windows and model-driven endpoint | LiveKit fixed: `min_delay 0.5`, `max_delay 3.0`; streaming `0.3 / 2.5` (turn.py:148-162). Model below threshold uses `max_delay` (audio_recognition.py:1791-1796). Pipecat: speech timeout `0.6` (speech_timeout_user_turn_stop_strategy.py:52). OpenAI server_vad `silence_duration_ms` 200 (beta client.js:219) or 500 (agents App.tsx:268); semantic_vad default in agents-js. | `SILENCE_END_MS = 1500`, `HESITANT_END_MS = 2800`, `INCOMPLETE_END_MS = 5000` (endpoint.ts:26, 28, 38). Verdict only at 400 ms candidate (33). | Our fallback is about 1 s slower than LiveKit's `min_delay` and the OpenAI defaults. The design is deliberate (reminiscing pauses), so do not copy blindly. Recommend measuring on recorded speech. If the verdict path is reliable, consider 1000 ms as the fallback, keeping the hesitant window. Compare against the 1000 ms p95 target in conversation-metrics.ts. |
| 6 | Audio buffering and time-to-first-audio | Unmute worklet: 80 ms initial buffer, 10 ms resume buffer, 5 ms increments capped at 80 ms, 30 s cap (audio-output-processor.js:22-34). Streamed Opus packets. | Full WAV/MP3 blob per sentence group (talk-room.tsx:281). Next group prefetched (336-337). Gap clamped to 1000 ms (280). | Speech cannot start until the first group is fully downloaded. Recommend measuring time from answer to first sound. If it matters, stream the first group (MediaSource or chunked decode). Unmute's buffer policy is a model for underrun handling if we stream. |
| 7 | Latency masking and preemptive work | LiveKit: `preemptive_generation.enabled: True`, `preemptive_tts: False` (turn.py:238-241). Pipecat: eager end-of-turn mixin (`turns/eager_end_of_turn_mixin.py`). Unmute: none found in client. | None. Answer starts only after endpoint, transcription and LLM (use-hands-free.ts:182-186, talk-room.tsx:153). | Recommend evaluating a speculative LLM call on `endCandidate` that is cancelled on `incomplete` or speech resume. Constrain it to the existing router rules (no tools, schema-validated output, AGENTS.md invariant 5). Discarded calls cost tokens, so measure the hit rate first. |
| 8 | Onset gating and mic processing | Pipecat VAD: `confidence 0.7`, `start_secs 0.2`, `min_volume 0.6` (vad_analyzer.py:25-28). Unmute uplink: `noiseSuppression: false`, `echoCancellation: true`, `autoGainControl: true` (useAudioProcessor.ts:86-88). | Onset is probability-only, `SPEECH_PROB 0.6` and `ONSET_MS 120` (endpoint.ts:12, 16). Mic: `echoCancellation`, `noiseSuppression`, `autoGainControl` all true (use-hands-free.ts:252). | No energy floor, so quiet noise above 0.6 probability can open a run (noise scenario only tests scripted frames). Noise suppression on the transcription input may cost word accuracy; Unmute chose to turn it off for STT. Recommend an RMS floor on onset, and an A/B of transcription accuracy with noise suppression off, using recorded memorial-style speech. |
| 9 | Mute the mic during agent speech | Pipecat user-mute strategies (`turns/user_mute/`: always, first-speech, mute-until-first-bot, function-call). Unmute: "uninterruptible" window (see row 2). | Mic open throughout, relying on barge-in (use-hands-free.ts:215; talk-room.tsx:152). | Covered by rows 1-2. A simpler option is mute-until-first-bot-complete for the greeting only. |
| 10 | Backchannel input type | Pipecat RTVI: `backchannel` user-input type that does not interrupt or reach the LLM (client-js/rtvi/messages.ts:232-239). Our code: short voiced runs are ignored only if under 300 ms (endpoint.ts:143-145). | No backchannel type. Acknowledgements of 300 ms or more interrupt (row 1). | Covered by row 1. Keep a backchannel scenario in the metrics suite with 300-400 ms "mm". |
| 11 | Smart Turn model parity | Pipecat and LiveKit both use an end-of-turn model with threshold 0.5 (Smart Turn `inference.py:58`). Pipecat runs the batch model after up to 3 s silence in its default path (base_smart_turn.py:27, 133-135). | Same model, same 0.5 threshold, same 8 s window (smart-turn.ts:34-39, 56-64), judge at 400 ms silence (endpoint.ts:33). Browser WASM, one thread (smart-turn.ts:274-275). | Parity on the model. Our judge runs much earlier than Pipecat's default path, which is the right choice for latency, but the browser CPU time is unmeasured. Recommend measuring judge latency on a mid-range laptop and phone. |
| 12 | Real-audio evaluation | Pipecat evals and simulations (pipecat/src/pipecat/evals/). Unmute loadtests (`unmute/loadtest`). | Scripted-frame metrics only (conversation-metrics.ts:1-12, 52-113). The file references FD-Bench. | No recorded-speech benchmark in this file. Recommend adding a small recorded set (consented, anonymised) for barge-in, backchannel, and hesitation, and running the same thresholds on it. |

---

## 7. Top 8 gaps (short summary)

1. **Barge-in on 300 ms of VAD alone.** No blip rule, no volume floor, no transcript check (endpoint.ts:18, 143-158). LiveKit uses 500 ms and an optional word minimum. Pipecat applies a word minimum while the bot speaks. Fix: raise the onset to about 500 ms, apply the blip rule, and consider a partial transcript check.
2. **No grace period at playback start.** Echo can trigger barge-in before AEC settles. Unmute waits 3 s before VAD interruption. Fix: a 1-1.5 s uninterruptible window after `agentSpeakingStart`.
3. **Barge-in stops the answer permanently.** `stopVoice()` plus the interrupted mark (talk-room.tsx:233-240, 253-257). LiveKit pauses and resumes after 2 s with no real turn. Fix: pause, then resume on no transcript.
4. **Played position is not measured or sent.** `agentPositionMs` is computed and dropped (endpoint.ts:161; use-hands-free.ts:180-181). The OpenAI SDKs truncate at the played `audio_end_ms`. Fix: read `audio.currentTime`, report played seconds, and mark only unheard sentences.
5. **Fallback end-of-turn windows are long.** 1500 ms / 2800 ms (endpoint.ts:26, 28). LiveKit's fixed minimum is 500 ms and its streaming default 300 ms. Fix: measure on recorded speech, then consider about 1000 ms as the fallback when the verdict is available.
6. **Whole-clip playback.** Speech waits for each sentence group to download in full (talk-room.tsx:281). Unmute starts after 80 ms of audio with a streaming buffer. Fix: measure time-to-first-audio, then stream the first group if it matters.
7. **No latency masking.** No speculative LLM start on the candidate endpoint. LiveKit enables preemptive generation by default (turn.py:240). Fix: prototype a cancellable speculative call, bounded by the router rules, after measuring the hit rate.
8. **No onset energy gate; noise suppression on the transcription path.** Probability-only onset (endpoint.ts:12, 16) and `noiseSuppression: true` (use-hands-free.ts:252). Pipecat gates on min_volume 0.6 (vad_analyzer.py:25-28). Unmute turns noise suppression off for STT (useAudioProcessor.ts:87). Fix: add an RMS floor and A/B transcription accuracy with noise suppression off.

## 8. Notes on our metrics and code quality

- The metric thresholds in conversation-metrics.ts are internally consistent with endpoint.ts. The documented backchannel is 150-250 ms (conversation-metrics.ts:98) and the documented noise is a 64 ms cough or "mm" (lines 103-104). Neither covers a 300 ms or longer cough, so row 1 is not tested. I did not read the scenario fixtures themselves (`apps/web/test/unit`), so this is based on the docs in the metrics file.
- `agentPositionMs` is never consumed (use-hands-free.ts:181). Either use it (row 4) or remove it.
- `agentSpeakingStart` is always pushed without `positionMs` (use-hands-free.ts:203, 302-304), so `agentBaseMs` is always 0.
- `talk-room.tsx:325-337`: the `count` loop uses `clip.segmentCount` from the response header. Behaviour looks right, but it is not covered by any test I found in this read.
