# LiveKit Agents: conversational flow control at source level (Python `livekit-agents` 1.x, turn detector)

Scope and method. I cloned `github.com/livekit/agents` and read the code at tag `livekit-agents@1.9.1` (commit 62929fc0, tagged 2026-12-02, the latest stable release as of 2026-12-09). Every default below is from that tag unless another version is named. Release notes came from the GitHub releases API. A `livekit-agents@2.0.0b2` beta (2026-11-18) exists, but it restructures the repo around a Rust core (`rust/crates/lk-agents-voice/...`), and I did not analyse it.

Abbreviations: `B` = `https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents`. Labels: **VERIFIED** means I read the source or page myself. **SNIPPET** means the claim comes only from a search-result summary.

## 1. Endpointing: when does LiveKit decide the user's turn has ended?

### Takeaway
LiveKit waits a fixed delay after the user's last VAD-detected speech before committing a turn. The delay is `min_delay`, or `max_delay` when the turn-detector probability is below the per-language `unlikely_threshold`. In 1.9.1 the default `AgentSession` uses the streaming audio `inference.TurnDetector()` with Silero VAD, so the effective defaults are **min 0.3 s / max 2.5 s**. Without a streaming detector they are 0.5 s / 3.0 s. An opt-in `"dynamic"` mode learns `min_delay` from the user's own pauses with an exponential moving average (EMA), `alpha` 0.9.

### Cited findings
- **VERIFIED.** Endpointing defaults are `mode="fixed"`, `min_delay=0.5`, `max_delay=3.0`, `alpha=0.9` (`_ENDPOINTING_DEFAULTS`). With a streaming turn detector, `_STREAMING_ENDPOINTING_DEFAULTS` applies: `min_delay=0.3`, `max_delay=2.5`. `_resolve_endpointing` picks the streaming set when `turn_detection` is a `_StreamingTurnDetector`. — [turn.py L129-163, L314-331](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/turn.py#L129-L331)
- **VERIFIED.** Since at least 1.6.1, `AgentSession` defaults `turn_detection` to `inference.TurnDetector()` and `vad` to `inference.VAD(model="silero")`. I checked the tags 1.6.1, 1.7.0, 1.8.0, 1.8.12, 1.9.0 and 1.9.1. — [agent_session.py L601-603, L665-668](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/agent_session.py#L601-L668)
- **VERIFIED.** `TurnDetector()` resolves to `version="v1"` (the cloud model, `turn-detector-v1`) when the agent is hosted on LiveKit Cloud or running in dev mode. Otherwise it resolves to `"v1-mini"` (local CPU). If cloud credentials are missing in auto mode, it logs a warning and falls back to v1-mini. — [inference/eot/detector.py ~L58-104](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/inference/eot/detector.py)
- **VERIFIED.** The deprecated keyword arguments `min_endpointing_delay` and `max_endpointing_delay` still work. They map to `turn_handling={"endpointing": {"min_delay", "max_delay"}}` and are due for removal in v2.0. `TurnHandlingOptions` was introduced in 1.5.0 (2026-03-19). — [turn.py L352-378](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/turn.py#L352-L378); [1.5.0 release notes](https://github.com/livekit/agents/releases/tag/livekit-agents%401.5.0)
- **VERIFIED. The decision algorithm** (`AudioRecognition._run_eou_detection` → `_bounce_eou_task`):
  1. `endpointing_delay = self._endpointing.min_delay`. — [audio_recognition.py L1705](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/audio_recognition.py#L1705)
  2. If the detector does not support `self._last_language`, it logs "Turn detector does not support language" and skips prediction, so the delay stays at `min_delay`. — [L1731-1732](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/audio_recognition.py#L1731)
  3. Otherwise it gets the probability and the `unlikely_threshold`. If `probability < unlikely_threshold`, then `endpointing_delay = max_delay`. There is no interpolation; it is binary. — [L1790-1796](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/audio_recognition.py#L1790-L1796)
  4. It sleeps `endpointing_delay + (last_speaking_time - now)`. The delay counts from the end of speech, so the time spent on inference is absorbed into the delay rather than added to it. — [L1923-1932](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/audio_recognition.py#L1923-L1932)
  5. If an STT is configured and no final transcript exists yet, it returns without committing ("A later final transcript will re-enter EOT detection"). — [L1934-1936](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/audio_recognition.py#L1934)
  6. It calls `hooks.on_end_of_turn(...)`. If that commits, it clears `_audio_transcript`, the confidences and the timestamps, and flushes the detector stream. — [L1975, L2040-2066](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/audio_recognition.py#L1975-L2066)
- **VERIFIED.** Triggers: the bounce task is re-armed (and any previous one cancelled) on VAD END_OF_SPEECH, on every FINAL_TRANSCRIPT while the user is not speaking, and on STT END_OF_SPEECH in `"stt"` mode. — [L1583-1612, L1388-1392, L1449-1506, L2074-2085](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/audio_recognition.py#L1388-L2085)
- **VERIFIED.** Streaming detector timing: on VAD INFERENCE_DONE, once accumulated silence reaches `MIN_SILENCE_DURATION_MS = 200` ms while the user is speaking, `turn_detector_stream.predict()` starts early. If speech resumes, the prediction is cancelled. The bounce task waits up to `prediction_timeout` (`DEFAULT_PREDICTION_TIMEOUT = 1.0` s) for the result. On timeout it logs "eot prediction timed out, committing without a prediction" and uses `min_delay`. The timeout also triggers the cloud→v1-mini fallback. `PREFIX_PADDING = 0.5` s of pre-onset audio is kept for each turn. — [audio_recognition.py L1560-1581, L1751-1778](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/audio_recognition.py#L1560-L1778); [inference/eot/base.py L33-41, L240-246](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/inference/eot/base.py#L33-L41)
- **VERIFIED.** Legacy text turn detector (`livekit.plugins.turn_detector`, now deprecated with a `DeprecationWarning`):
  - Input: the last `MAX_HISTORY_TURNS = 6` user and assistant text messages, capped at `MAX_HISTORY_TOKENS = 128`.
  - Local inference timeout: 3 s. Remote timeout: 2 s.
  - Model revisions: `en` = `v1.2.2-en`, `multilingual` = `v0.4.1-intl`.
  - `unlikely_threshold` comes from `languages.json` in the Hugging Face repo, unless a constructor override is set.
  — [plugin base.py L25-26, L239-288](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-plugins/livekit-plugins-turn-detector/livekit/plugins/turn_detector/base.py); [models.py](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-plugins/livekit-plugins-turn-detector/livekit/plugins/turn_detector/models.py); [multilingual.py L15, L64](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-plugins/livekit-plugins-turn-detector/livekit/plugins/turn_detector/multilingual.py)
- **VERIFIED.** Legacy multilingual `unlikely_threshold` values (`v0.4.1-intl`): en 0.011, zh 0.0066, de 0.0062, nl 0.0077, pt 0.0069, es 0.0058, fr 0.0078, it 0.0037, ja 0.0096, ko 0.0156, ru 0.0032, tr 0.0045, id 0.0132, hi 0.0398. The English-only model (`v1.2.2-en`) uses en 0.0289. These are probabilities: the turn is held open only when P(EOU) falls below about 1–4%. — [HF languages.json v0.4.1-intl](https://huggingface.co/livekit/turn-detector/raw/v0.4.1-intl/languages.json); [HF languages.json v1.2.2-en](https://huggingface.co/livekit/turn-detector/raw/v1.2.2-en/languages.json)
- **VERIFIED.** Streaming-detector thresholds are not in the repo:
  - Cloud v1 thresholds arrive from the server in `session.created`.
  - v1-mini thresholds come from `livekit.local_inference.EOT_THRESHOLDS`, a compiled wheel (`livekit-local-inference` 0.3.x) that I did not download.
  - Overriding a threshold logs a warning that "the server provides calibrated defaults".
  — [inference/eot/languages.py](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/inference/eot/languages.py); [detector.py `_warn_threshold_override`](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/inference/eot/detector.py)
- **VERIFIED. Dynamic endpointing** (`mode="dynamic"`, introduced in 1.5.0 and opt-in; the default is `"fixed"`):
  - `DynamicEndpointing` keeps an `ExpFilter(alpha, initial=min_delay, min_val=min_delay, max_val=max_delay)` over observed pauses. `max_delay` is a fixed ceiling and is not learned. A 1.7.x fix (PR #6265) keeps it constant.
  - It learns from (1) pauses between consecutive user utterances when no agent turn intervened and the pause is ≤ `max_delay`, and (2) "immediate interruption" pauses: the user paused, the agent started, and the user barged in within `min_delay`. That pattern is treated as a false end-of-turn, so `min_delay` grows to cover such pauses.
  - Backchannels confirmed by the adaptive detector are excluded, unless the user's speech started within 0.25 s of the agent's (`_AGENT_SPEECH_LEADING_SILENCE_GRACE_PERIOD`, which accounts for TTS leading silence).
  — [endpointing.py L7, L49-272](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/endpointing.py#L49-L272); [release notes 1.5.0 / 1.7.x](https://github.com/livekit/agents/releases)
- **VERIFIED.** The pipeline does not use `alpha` 0.9 in fixed mode; it only matters for `"dynamic"`. — [turn.py L145-148](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/turn.py#L145)

### Inferences
- The probability only switches between two delays. There is no "very likely complete, so respond faster than `min_delay`" path. The lowest possible latency is `min_delay` after VAD end of speech (0.3 s by default with the streaming detector), plus VAD's own end-of-speech hangover.
- With the defaults, an incomplete-sounding turn waits 2.5 s of silence before the agent replies. Posthumous's reminiscence users may pause longer than that mid-thought. Dynamic mode raises only `min_delay` and never `max_delay`, so long pauses still need a larger `max_delay`.

### Gaps
- The numeric v1 and v1-mini thresholds and backchannel thresholds were not visible. They are server-side or in a compiled wheel.
- The ExpFilter sample formula was not read line by line. I saw only its signature and its clamp to [min, max].

## 2. Preemptive generation

### Takeaway
Preemptive generation is **on by default** since 1.5.0. In the default VAD and turn-detector mode, the LLM call starts on every final transcript (and every STT "preflight" transcript) that changes the accumulated user text, before end-of-turn is decided. TTS is not preemptive by default since 1.5.4. At commit, the preemptive reply is reused only if the transcript is word-for-word equivalent (case- and punctuation-insensitive) and the chat context, tools and tool choice are unchanged. Otherwise it is cancelled and regenerated.

### Cited findings
- **VERIFIED.** Defaults: `enabled=True`, `preemptive_tts=False`, `max_speech_duration=10.0` s (no preemption if the user has been speaking longer than this), `max_retries=3` attempts per user turn. The counter resets when the turn completes. — [turn.py L217-244](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/turn.py#L217-L244); [agent_activity.py L2999-3005, L3179](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/agent_activity.py#L2999-L3005)
- **VERIFIED.** History of the default: 1.5.0 (2026-03-19) states "Preemptive generation is now enabled by default". At that point it said "starts LLM and TTS inference". 1.5.4 (2026-04-16) added `PreemptiveGenerationOptions` and "refines default behavior… for long or intermittent user speech", which is when `preemptive_tts` defaulted to False. — [1.5.0 release](https://github.com/livekit/agents/releases/tag/livekit-agents%401.5.0); [1.5.4 release](https://github.com/livekit/agents/releases/tag/livekit-agents%401.5.4)
- **VERIFIED. When it fires:**
  - In `_process_stt_event` FINAL_TRANSCRIPT, the final text is appended to `_audio_transcript`. If turn detection is VAD-based (the default, including a turn-detector object) or the turn has been committed, and `transcript_changed`, then `on_preemptive_generation(new_transcript=<full accumulated text>)` runs.
  - This happens **even while the user is still speaking**. EOU detection runs only `if not self._speaking`, but the preemptive call has no such guard.
  - PREFLIGHT_TRANSCRIPT events (Deepgram Flux eager EOT, Soniox, Gradium) also trigger it, using the accumulated text plus the preflight text.
  — [audio_recognition.py L1329-1392, L1394-1432](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/audio_recognition.py#L1329-L1432)
- **VERIFIED. Each new attempt cancels the previous one** (`_cancel_preemptive_generation`). The new reply runs `_generate_reply(..., schedule_speech=False)` on a copy of `agent.chat_ctx` plus the user message. — [agent_activity.py L2988-3032](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/agent_activity.py#L2988-L3032)
- **VERIFIED.** No preemption while the agent's current speech is still playing. The attempt is parked and retried only if that speech is interrupted and the user has added no words (fix in 1.9.1, PR #8892). — [agent_activity.py L2943-2984](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/agent_activity.py#L2943-L2984); [1.9.1 release](https://github.com/livekit/agents/releases/tag/livekit-agents%401.9.1)
- **VERIFIED.** Stale detection: `on_preflight_stale` cancels the preemptive reply as soon as an interim transcript is no longer equivalent. — [agent_activity.py L3034-3047](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/agent_activity.py#L3034)
- **VERIFIED. Reuse at commit:**
  - Reuse requires `_transcripts_equivalent(preemptive.info.new_transcript, final)`: the casefolded word lists match, ignoring punctuation. It also requires `preemptive.chat_ctx.is_equivalent(temp_mutable_chat_ctx)` (after `on_user_turn_completed` edits), `tools ==` and `tool_choice ==`.
  - If all match, the existing speech handle is scheduled and the stored user message is updated to the final transcript. The log reads "using preemptive generation" with `preemptive_lead_time`.
  - Otherwise it logs "preemptive generation invalidated…", cancels, and generates a fresh reply.
  — [agent_activity.py L169-183, L3325-3374](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/agent_activity.py#L3325-L3374)
- **VERIFIED.** Preemptive TTS (when enabled) starts synthesis before scheduling. The user message is inserted into the chat context only once the speech is scheduled, so a discarded preemptive attempt never writes history. — [agent_activity.py L4166-4194](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/agent_activity.py#L4166-L4194)

### Inferences
- Cost: up to 3 extra LLM calls per user turn in the default configuration, more if the STT emits many finals. The 10 s cap limits this for long reminiscence turns.
- The reuse check is exact-text after normalisation. If the user adds even one word after a short pause, the preemptive reply is discarded.

### Gaps
- No published LiveKit latency saving for preemptive generation was found.

## 3. User continuation after commit: are the utterances merged?

### Takeaway
**No merge.** After a commit, `AudioRecognition` clears its transcript buffer. If the user resumes speaking while the agent is thinking or speaking, that speech becomes a **new, separate user turn**. At its commit, the in-flight reply is interrupted and a second user `ChatMessage` is appended. The first user message is already in the chat context (it was inserted when the reply was scheduled), along with any partially played assistant text. The new reply is generated with the context: user A, [assistant partial, interrupted], user B. Merging happens only **before** commit: speech resumed during the endpointing wait cancels the bounce task, and transcripts keep accumulating into one `_audio_transcript`.

### Cited findings
- **VERIFIED. Before commit.**
  - On VAD START_OF_SPEECH, the eou_wait span ends with "user_resumed", the pending `_end_of_turn_task` is cancelled, and any in-flight streaming EOT prediction is cancelled.
  - `_audio_transcript` is not cleared, so later finals are appended (`self._audio_transcript += f" {transcript}"`) and the eventual turn contains both parts.
  - The STT-mode START_OF_SPEECH does the same and sets `_user_turn_committed = False`.
  — [audio_recognition.py L1529-1558, L1355-1356, L1507-1526](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/audio_recognition.py#L1507-L1558)
- **VERIFIED.** At commit, the transcript is cleared: `self._audio_transcript = ""`, confidences and `_last_final_transcript_time` are reset, and the streaming detector is flushed ("turn committed"). — [audio_recognition.py L2040-2066](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/audio_recognition.py#L2040-L2066)
- **VERIFIED.** The user message is added to `agent._chat_ctx` inside `_pipeline_reply_task` once `speech_handle.scheduled` is true. This happens before the `if speech_handle.interrupted: return` check, so an interrupted reply still leaves its user message in history. — [agent_activity.py L4189-4200](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/agent_activity.py#L4189-L4200)
- **VERIFIED.** For the second turn, `_user_turn_completed_impl` runs `await current_speech.interrupt(source="user_turn")` when interruptions are allowed. It then builds a new `ChatMessage(role="user", content=[new_transcript])` and generates a reply. If yet another turn has started meanwhile, the stale reply is interrupted after creation, with the comment "otherwise we may lose data like the beginning of a user speech". — [agent_activity.py L3220-3240, L3376-3382](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/agent_activity.py#L3220-L3382)
- **VERIFIED.** If the current speech is not interruptible, the reply to the new turn is skipped. The user message is kept only when `discard_audio_if_uninterruptible=False` (the default is True, so the turn is dropped). — [agent_activity.py L3221-3236](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/agent_activity.py#L3221-L3236); [turn.py L182-184](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/turn.py#L182)
- **VERIFIED.** No message-merge logic exists. A grep for merge, concat or combine in `agent_activity.py` and `audio_recognition.py` finds only `chat_ctx.merge` for AgentTask sub-conversations. — [agent_activity.py L4581-4588](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/agent_activity.py#L4581)
- **VERIFIED.** An optional `user_turn_limit` (`max_words`, `max_duration`; both `None` = disabled) accumulates across consecutive user turns until the agent actually speaks, then fires `on_user_turn_exceeded`. It counts across turns but does not merge messages. — [turn.py L247-273](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/turn.py#L247-L273); [agent_activity.py `on_user_turn_exceeded`](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/agent_activity.py#L3401)

### Inferences
- The LLM sees two consecutive user messages around an interrupted assistant fragment. It is left to the model to treat them as one thought. Posthumous's "repair from a short sound" (C-G7) and any merge behaviour are design choices beyond what LiveKit does.

### Gaps
- I did not trace the edge case where a reply is interrupted before `_mark_scheduled()`. `_schedule_speech` marks it scheduled when queued, so this window looks negligible, but I have not proved it.

## 4. Interruptions: thresholds, false-interruption resume, adaptive barge-in model

### Takeaway
Defaults (1.9.1):

| Setting | Default |
|---|---|
| Interruptions `enabled` | True |
| `min_duration` | 0.5 s of VAD speech |
| `min_words` | 0 |
| `false_interruption_timeout` | 2.0 s |
| `resume_false_interruption` | True |
| `discard_audio_if_uninterruptible` | True |
| `backchannel_boundary` | (1.0, 1.0) s |
| `aec_warmup_duration` | 3.0 s (no interruptions during warm-up) |

Barge-in **pauses** playback rather than stopping it. If no final transcript arrives and no turn is committed within 2 s after the user stops, playback **resumes** from where it paused. An audio "adaptive interruption" model (1.5.0+) separates barge-ins from backchannels. It is on by default only on LiveKit Cloud or in dev mode; self-hosted production gets VAD-only unless `mode="adaptive"` is set.

### Cited findings
- **VERIFIED.** `_INTERRUPTION_DEFAULTS` = enabled True, discard_audio_if_uninterruptible True, min_duration 0.5, min_words 0, resume_false_interruption True, false_interruption_timeout 2.0, backchannel_boundary (1.0, 1.0). `mode` is absent, meaning auto. — [turn.py L166-214](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/turn.py#L166-L214)
- **VERIFIED.** `_DEFAULT_AEC_WARMUP_DURATION = 3.0`: interruption by audio is ignored while AEC warm-up is active. — [agent_session.py L120](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/agent_session.py#L120); [agent_activity.py L2679-2681](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/agent_activity.py#L2679)
- **VERIFIED. VAD trigger:** in `on_vad_inference_done`, `active_speech = ev.speech_duration >= min_duration` (0.5 s) calls `_interrupt_by_audio_activity()`. In STT mode it does so only if STT end of speech has not arrived or VAD speech is ongoing. — [agent_activity.py L2811-2827](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/agent_activity.py#L2811-L2827)
- **VERIFIED. Word gate:** if `min_words > 0` and an STT exists, the interruption is skipped until the current transcript has that many words, using `split_words(..., split_character=True)` with a TODO about multi-language splitting. The same gate applies at end of turn: a turn shorter than `min_words` while the agent speaks is not committed, and the preemptive reply is cancelled. — [agent_activity.py L2688-2698, L3089-3101](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/agent_activity.py#L2688-L3101)
- **VERIFIED. Pause rather than stop:**
  - If `_pause_enabled()` (resume_false_interruption, a non-None timeout, and an audio output with `can_pause`), barge-in calls `audio_output.pause()`, sets the agent state to "listening" and records `_paused_speech`. Otherwise it calls `current_speech.interrupt(source="audio_activity")`.
  - On user end of speech, the false-interruption timer starts with `timeout` 2.0 s.
  - Any final transcript, or a turn commit that produces a reply, interrupts the paused handle for real via `_cancel_speech_pause`.
  - When the timer fires with a turn decision still pending, it waits for that decision. If speech is still paused, it calls `audio_output.resume()` and emits `agent_false_interruption` (resumed=True).
  — [agent_activity.py L2700-2742, L2780-2800, L2895-2929, L5563-5575, L5630-5692, L5694-5729](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/agent_activity.py#L5563-L5729)
- **VERIFIED.** In 1.5.0, `AgentFalseInterruptionEvent.message` and `.extra_instructions` were deprecated in favour of "Automatic resume via adaptive interruption". The old keyword arguments `allow_interruptions`, `min_interruption_duration`, `min_interruption_words`, `false_interruption_timeout`, `resume_false_interruption` and `agent_false_interruption_timeout` still map into `turn_handling.interruption` and are due for removal in v2.0. — [1.5.0 release](https://github.com/livekit/agents/releases/tag/livekit-agents%401.5.0); [turn.py L380-395](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/turn.py#L380-L395)
- **VERIFIED. Adaptive interruption enablement** (`_resolve_interruption_detection`):
  - It is enabled only when there is a VAD, an STT is present (or a realtime model with server turn detection off), turn detection is not "manual" or "realtime_llm", and interruptions are allowed.
  - With mode unset and the agent neither hosted nor in dev mode, it logs "adaptive interruption is disabled by default in production mode".
  - On an unrecoverable error it degrades to VAD.
  — [agent_activity.py L5825-5881, L5759-5785](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/agent_activity.py#L5759-L5881)
- **VERIFIED. Adaptive detector constants:** `MIN_INTERRUPTION_DURATION = 0.05` s (two 25 ms frames), `MAX_AUDIO_DURATION = 3` s, `DETECTION_INTERVAL = 0.1` s, `AUDIO_PREFIX_DURATION = 1.0` s, `REMOTE_INFERENCE_TIMEOUT = 0.7` s. The threshold is a server default unless overridden. The docstring says `audio_prefix_duration` defaults to 0.5 s, which contradicts the 1.0 s constant. — [inference/interruption.py L52-58, L278-300](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/inference/interruption.py#L52-L300)
- **VERIFIED.** `backchannel_boundary` (1.0, 1.0): for the first second after the agent starts speaking, adaptive backchannel verdicts are ignored and VAD decides. For the last second, late transcripts count as real turns. This option is Python-only. While the agent speaks with adaptive detection on, STT events are held in a "transcript gate". They are flushed if the overlap is judged an interruption and trimmed if it is a backchannel. — [turn.py L197-203](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/turn.py#L197); [audio_recognition.py L1296-1303, L1614-1638](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/audio_recognition.py#L1614-L1638); [LiveKit docs: adaptive interruption handling](https://docs.livekit.io/agents/logic/turns/adaptive-interruption-handling.md)
- **VERIFIED (vendor numbers).** Adaptive interruption model:
  - Precision 86% and recall 100% at 500 ms of overlapping speech, on an undescribed held-out set.
  - Rejects 51% of VAD-based barge-ins and detects true barge-ins faster than VAD in 64% of cases.
  - Inference takes 30 ms or less. The median audio needed to trigger is 216 ms.
  - Architecture is an audio encoder plus a CNN, trained on "hundreds of hours" of real two-party conversation with noise augmentation.
  - Multilingual, with no list of languages. Free on LiveKit Cloud, with 40,000 free inference requests a month for local development.
  - Published 2026-03-19, Python 1.5.0+.

  Note a wording conflict: the 1.5.0 release notes say "Detects true interruptions **64% faster** than VAD alone", while the blog says faster "in 64% of cases". — [LiveKit blog, Adaptive Interruption Handling](https://livekit.com/blog/adaptive-interruption-handling); [1.5.0 release](https://github.com/livekit/agents/releases/tag/livekit-agents%401.5.0)
- **VERIFIED.** Docs: with a realtime model, a confirmed backchannel drops the whole turn ("all-or-nothing"). The STT pipeline drops only the backchannel portion. The docs say the model "might perform better with English in some cases". — [docs](https://docs.livekit.io/agents/logic/turns/adaptive-interruption-handling.md)
- **SNIPPET.** The FireRedChat paper (arXiv 2509.06502) reports a 33.4% false barge-in rate for LiveKit, with T90 140 ms, under a different method. This likely predates adaptive interruption and was not opened. — [arXiv 2509.06502](https://arxiv.org/pdf/2509.06502)
- **VERIFIED.** The turn-detection event carries a `backchannel_probability` (cloud v1 only), and `on_agent_backchannel_opportunity` is wired. The agent-side handler is a no-op TODO in 1.9.1 ("consume the backchannel opportunity internally… Kept internal for now"). LiveKit does not yet produce agent backchannels. — [turn.py L32-43](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/turn.py#L32-L43); [agent_activity.py L3053-3056](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/agent_activity.py#L3053)

### Inferences
- The pause-and-resume pattern with a 2 s timeout, plus "final transcript means real interruption", is a cheap way to avoid restarting an answer after a cough. Its weakness is that any STT final, even "mm", interrupts for real unless `min_words` is above 0 or the adaptive detector filters it out.
- For self-hosted deployments, adaptive interruption needs LiveKit Cloud inference credentials and counts against quota. It is not a local model.

### Gaps
- No per-language precision or recall for the adaptive model. No Vietnamese evaluation.

## 5. How interrupted agent speech and the chat context are recorded and trimmed

### Takeaway
An interrupted reply is stored as an assistant `ChatMessage` with `interrupted=True`. It contains only the text that reached the user (`synchronized_transcript` at the playback position). Unplayed segments contribute nothing. The voice pipeline does **not** trim the chat context automatically. Trimming (`ChatContext.truncate(max_items)`) and summarisation (`_summarize`, `keep_last_turns=2`) are developer-invoked or limited to specific features such as TaskGroup, answering-machine detection (AMD) and delegation.

### Cited findings
- **VERIFIED.** `_ForwardOutput.forwarded_text` is "The text that actually reached the user, accounting for interruptions". It returns "" if the output was skipped, `synchronized_transcript` if it was partial, and the full text otherwise. `playback_position` is recorded too. — [generation.py L700-719, L786-810](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/generation.py#L700-L810)
- **VERIFIED.** The pipeline adds `chat_ctx.add_message(role="assistant", content=forwarded_text, interrupted=speech_handle.interrupted or any(out.tts_failed ...))`, with the comment "a reply cut short by a failed TTS reads as interrupted to the LLM". A message is added only if `forwarded_text` is non-empty. — [agent_activity.py L4418-4450](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/agent_activity.py#L4418-L4450)
- **VERIFIED.** For realtime models, `rt_session.truncate(message_id, audio_end_ms=playback_position*1000, audio_transcript=forwarded_text)` keeps the server-side history aligned with what was heard. — [agent_activity.py L5266-5292](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/agent_activity.py#L5266-L5292)
- **VERIFIED.** `ChatContext.truncate(max_items)` keeps the last N items, drops a leading function call or output, and re-prepends the leading system or developer instructions. In `voice/`, `truncate(max_items=...)` is called only in `voice/amd/_chat_context.py`, plus the EOU detector's 6-turn window. — [llm/chat_context.py L684-718](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/llm/chat_context.py#L684-L718); [audio_recognition.py L59](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/audio_recognition.py#L59)
- **VERIFIED.** `ChatContext._summarize(llm, keep_last_turns=2)` is used by `beta/workflows/TaskGroup(summarize_chat_ctx=True)`, which is on by default for TaskGroup. The delegation helper reads the newest `max_items=20` items. — [llm/chat_context.py L928-960](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/llm/chat_context.py#L928); [beta/workflows/task_group.py L50-67](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/beta/workflows/task_group.py#L50); [llm/delegation.py L115-138](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/llm/delegation.py#L115)

### Inferences
- The `interrupted` flag plus "only what was heard" matches what Posthumous needs for invariant 4 (claims cite what the viewer actually received). How `interrupted=True` is shown to a given LLM depends on the provider adapter, which I did not check.

### Gaps
- I did not check how each LLM plugin serialises `interrupted=True`, for example as an annotation in the prompt.

## 6. User idle / away state

### Takeaway
`user_away_timeout` defaults to **15.0 s** (1.9.1). The user state becomes `"away"` after 15 s in which both user and agent are in "listening" (mutual silence). It is not armed while the agent works, while a held activity or realtime background work is running, or before the remote participant is linked and subscribed. LiveKit's own examples use it to prompt a check-in through `generate_reply`, once or every 10 s, until the user speaks.

### Cited findings
- **VERIFIED.** `user_away_timeout: float | None = 15.0`; `None` disables it. The timer is set when agent state and user state are both "listening" and cancelled otherwise. Holds, unlinked or unsubscribed participants, and running realtime background work re-arm or suppress it. — [agent_session.py L448, L2259-2291, L2419-2421](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/agent_session.py#L2259-L2291)
- **VERIFIED.** A tool still running keeps the agent from reporting "listening", with the comment "'listening' would arm the away timer". — [agent_activity.py ~L4455-4460](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/agent_activity.py#L4455)
- **VERIFIED.** Example patterns:
  - The drive-thru example sets `user_away_timeout=10.0` and, on `user_state_changed → "away"`, loops `generate_reply(instructions="The user has been idle, see if they're still there")` every 10 s until the state changes.
  - The `livekit-expert` example checks in once per quiet spell with `allow_interruptions=True`.
  — [examples/drive_thru/agent.py L495-578](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/examples/drive_thru/agent.py#L495-L578); [examples/homepage/livekit-expert/behaviors/user_away.py](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/examples/homepage/livekit-expert/behaviors/user_away.py)

### Inferences
- For bereavement and reminiscence use, an automatic 15 s "are you still there?" prompt is likely too pushy. Posthumous should raise the timeout or disable it, or use the state only for UI cues. This is a design inference.

### Gaps
- None material.

## 7. Published accuracy and latency numbers, languages, and Vietnamese

### Takeaway
LiveKit publishes eot-bench latency at fixed false-cutoff budgets for the audio turn detector (v1, v1.1) and TPR/TNR for the legacy text model. **Vietnamese is not in any supported-language list.** In code, the two detectors handle an unsupported language differently. The legacy text model skips prediction, so the agent always waits only `min_delay`. The streaming v1 or v1-mini detector falls back to the default (English) threshold and still predicts.

### Cited findings
- **VERIFIED.** Turn Detector v1 (blog 2026-06-17, Python 1.6.1):
  - eot-bench false-cutoff rate at 300 ms: v1 9.9%, Deepgram Flux 12.9%, ultraVAD 27.7%.
  - At 600 ms: v1 4.5%, Soniox 5.5%, Flux 9.9%.
  - Mean latency 543 ms at a 5% cutoff budget and 295 ms at 10%.
  - Architecture: a semantic branch (audio encoder → adapter → fine-tuned LLM) plus an acoustic branch (encoder → recurrent layer for prosody), with a fusion head. No ASR step. The v1 blog says it uses "only the current user turn". v1-mini is quantised and pruned for CPU.
  - Cloud v1 includes 7,500 free inference requests a month for local development.
  — [LiveKit blog, Solving end-of-turn detection](https://livekit.com/blog/solving-end-of-turn-detection)
- **VERIFIED.** Turn Detector v1.1 (blog 2026-11-20):
  - English latency at a 5% cutoff budget: v1.1 810 ms vs v1 996 ms on all 2,288 turns (−19%), and 462 ms vs 543 ms on the original 400 turns.
  - At a 10% budget: 414 ms vs 632 ms (−34%).
  - Multilingual mean over 13 languages: 521 ms vs 631 ms at 5% and 329 ms vs 406 ms at 10%.
  - v1.1-mini: 1,124 ms at 5% (all English sets).
  - v1.1 reads the user's audio plus the **agent's last message as text** and the turn length. These inputs need Python Agents 1.8.12+. v1.1-mini uses audio only. Cloud users get it without code changes.
  — [LiveKit blog, Turn detector v1.1](https://livekit.com/blog/turn-detector-v1-1)
- **VERIFIED.** Legacy text model:
  - TPR about 99.3–99.4%. TNR 87.0% for English, 85.1% for Italian (lowest) and 96.3% for Hindi (highest).
  - Latency about 50–160 ms per turn on CPU, 396 MB on disk.
  - The HF `languages.json` gives English TNR 0.8696, Korean 0.9449 and Hindi 0.9627.
  - The model is "deprecated and slated for removal in version 2.0".
  — [LiveKit docs, Turn detector](https://docs.livekit.io/agents/logic/turns/turn-detector.md); [HF languages.json](https://huggingface.co/livekit/turn-detector/raw/v0.4.1-intl/languages.json)
- **VERIFIED.** Languages:
  - Multimodal v1/v1-mini (14): en, ar, de, es, fr, hi, id, it, ja, ko, nl, pt, tr, zh.
  - Legacy text model (14): the same set minus ar, plus ru.
  - **No Vietnamese in either.** v1-mini uses about 310–340 MB of memory per loaded copy.
  — [LiveKit docs, Turn detector](https://docs.livekit.io/agents/logic/turns/turn-detector.md)
- **VERIFIED. Code behaviour for an unlisted language such as `vi`:**
  - Streaming `ThresholdOptions.lookup` returns `self._thresholds.get(lang, self.default_threshold)`, and `supports()` is true whenever `lookup` is not None. A Vietnamese turn therefore gets an EOU prediction judged against the default (English) threshold.
  - The legacy plugin's `unlikely_threshold` returns None for languages missing from `languages.json`, so `supports_language` is False, prediction is skipped, and the delay is always `min_delay`.
  - If the STT reports no language, the streaming path uses "en".
  — [inference/eot/languages.py L79-92](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/inference/eot/languages.py#L79-L92); [plugin base.py L239-260](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-plugins/livekit-plugins-turn-detector/livekit/plugins/turn_detector/base.py#L239-L260); [audio_recognition.py L1731](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/audio_recognition.py#L1731)
- **SNIPPET.** p99lab's "turn-1" model page restates LiveKit v1's eot-bench numbers (9.9% at 300 ms, 4.5% at 600 ms, 543 ms at 5%) and claims mixed results against v1. — [HF p99lab/turn-1](https://huggingface.co/p99lab/turn-1)

### Inferences
- For Vietnamese speakers on LiveKit defaults, the v1 model would judge Vietnamese prosody and semantics with an English-calibrated threshold. Accuracy is unknown and could be biased either way. The safer LiveKit configuration for Vietnamese is VAD-only turn detection with a long fixed `max_delay`-equivalent `min_delay`, or dynamic endpointing. This is a design inference, not measured.
- No vendor publishes a false-cutoff rate for older or pausing speakers.

### Gaps
- Per-language eot-bench results for v1.1 are only in an interactive heatmap that I did not read. There are no Vietnamese results anywhere.
- No independent replication of the v1.1 numbers.

## 8. Corrections to `Natural voice conversation agents/turn_taking_barge_in.md`

### Takeaway
That file's LiveKit numbers are mostly right. It needs four precision fixes: which detector reads the agent's last message, how the timeout fallback works, the now-answered interruption-rule gap, and the defaults the session actually uses.

### Cited findings
- **Line 13** says v1 and v1-mini "also read the agent's last message". The v1 launch blog says v1 used only the current user turn. Reading the agent's last message as text arrived in **v1.1** (2026-11-20, needs Python 1.8.12+), and **v1.1-mini decides from audio alone**. The current docs describe the shipped model under the same name. — [v1 blog](https://livekit.com/blog/solving-end-of-turn-detection); [v1.1 blog](https://livekit.com/blog/turn-detector-v1-1)
- **Line 15** (min/max 0.5/3.0 vs 0.3/2.5): confirmed. Add that **0.3/2.5 is the effective default**, because `AgentSession` defaults to `inference.TurnDetector()` since 1.6.1. — [turn.py](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/turn.py#L151-L163); [agent_session.py L602](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/agent_session.py#L602)
- **Line 17** (timeout gives "probability 1.0" and a switch to v1-mini, about 1 s): broadly right, but in code the turn commits **without a prediction**, so `min_delay` applies. That is the same effect as P=1. The timeout is `DEFAULT_PREDICTION_TIMEOUT = 1.0` s, after which the session falls back to v1-mini. The default event with P=1.0 is returned when the audio channel is closed. — [audio_recognition.py L1771-1778](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/audio_recognition.py#L1771); [inference/eot/base.py L38, L208-213, L240-246](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/inference/eot/base.py#L38)
- **Lines 50 and 59** (no LiveKit false-interruption material; minimum-interruption duration and word count unverified): now answered. The defaults are `min_duration` 0.5 s, `min_words` 0, `false_interruption_timeout` 2.0 s and `resume_false_interruption` True, plus the adaptive model (section 4). — [turn.py L166-214](https://github.com/livekit/agents/blob/livekit-agents@1.9.1/livekit-agents/livekit/agents/voice/turn.py#L166-L214)

### Inferences
- None beyond the above.

### Gaps
- None.
