# Pipecat conversational flow control: a source-level behaviour spec (Pipecat 1.18.0, December 2026)

Research date: 2026-12-09. Method: a shallow clone of `pipecat-ai/pipecat` at commit `d11d5ea` (8 Dec 2026, after release **1.18.0 of 2026-12-04**) and of `pipecat-ai/smart-turn` at commit `4e12f2b` (9 Nov 2026). I read the source and CHANGELOG directly, downloaded the Smart Turn benchmark files from Hugging Face, and fetched a few doc and blog pages.

Labels:
- **VERIFIED**: I opened the source file, doc or data file myself.
- **VERIFIED (fetch summary)**: a page read through a summarising fetch tool. Quotes are likely accurate but were not seen raw.
- **SNIPPET/UNVERIFIED**: search-result text only.

Source links point at the pinned commit. `B` below stands for `https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/`.

**Corrections to `research_notes/Natural voice conversation agents/turn_taking_barge_in.md`:**
- (a) That note says Smart Turn has "no test-set accuracy and no per-language breakdown". Per-language benchmark files exist in the Hugging Face repo, and Vietnamese is the *lowest-scoring* language (see Q2).
- (b) That note lists "whether Pipecat implements a minimum word-count interruption rule" as a gap. It does, as `MinWordsUserTurnStartStrategy`, which is opt-in (see Q3).
- (c) That note says no backchannel method was found. Pipecat 1.13.0 added `UserBackchannelFrame`, but ships no detector that produces it (see Q3).
- (d) Daily's "Illustrated Primer" still quotes `VAD_STOP_SECS = 0.8`. That value is stale: the default became 0.2 s in 0.0.102 (Feb 2026).

---

## Q1. User turn aggregation, late transcripts, "user continues", and timeouts

### Takeaway
Since 0.0.99 (Jan 2026), `LLMUserAggregator` holds a `UserTurnController` that runs pluggable **start strategies** (default: VAD, then a transcript fallback; the first to decide wins) and **stop strategies** (default: Smart Turn v3 plus waiting for the transcript; all must agree).

A transcript that arrives after the turn was pushed to the LLM is not merged into the earlier message. It starts a new turn, which broadcasts an interruption that cancels the in-flight response. It is then written as a *separate* user message, and the LLM runs again. Some provider adapters (Anthropic, Bedrock, Perplexity) merge consecutive same-role messages at send time.

The old `aggregation_timeout` and `turn_emulated_vad_timeout` mechanisms are gone. They were replaced by:
- an STT-latency-aware wait (`ttfs_p99_latency`, fallback 1.0 s)
- a 5 s `user_turn_stop_timeout` watchdog.

### Cited Findings

**Architecture and defaults**
- **Default strategies (VERIFIED).** Start: `[VADUserTurnStartStrategy, TranscriptionUserTurnStartStrategy]`. Stop: `[TurnAnalyzerUserTurnStopStrategy(turn_analyzer=LocalSmartTurnAnalyzerV3())]`. These are used when `user_turn_strategies` is None. — [user_turn_strategies.py L409–433](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/turns/user_turn_strategies.py)
- **Default combine modes (VERIFIED).** `UserTurnStrategiesParams` defaults: `start_mode=StrategyMode.FIRST` (the first start strategy to decide starts the turn), `stop_mode=StrategyMode.ALL` (every stop strategy must agree). Both merge modes default to `MergeMode.REPLACE`, so a bot's lists replace an STT service's recommended lists. — [user_turn_strategies.py L63–93](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/turns/user_turn_strategies.py)
- **When the default became Smart Turn (VERIFIED).** The default stop strategy changed from `TranscriptionUserTurnStopStrategy` to `TurnAnalyzerUserTurnStopStrategy` + `LocalSmartTurnAnalyzerV3` in 0.0.102 (2026-02-10, PR #3689). — [CHANGELOG.md](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/CHANGELOG.md)
- **Turn strategy API introduced (VERIFIED).** It arrived in 0.0.99 (2026-01-13, PR #3045). `MinWordsInterruptionStrategy`, `FrameProcessor.interruption_strategies` and `TransportParams.turn_analyzer` were deprecated in the same release. — [CHANGELOG.md](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/CHANGELOG.md)

**`LLMUserAggregatorParams` defaults (VERIFIED)**

| Parameter | Default | Meaning |
|---|---|---|
| `audio_idle_timeout` | 1.0 | Force a speech stop if no audio frames arrive mid-speech (for example, mic muted) |
| `user_turn_stop_timeout` | 5.0 | Seconds without user activity before an open turn is force-ended |
| `user_idle_timeout` | 0 | Idle detection off |
| `user_waiting_timeout` | 0 | Waiting detection off |
| `vad_analyzer` | None | A default `SileroVADAnalyzer` runs if strategies need VAD; Silero supports only 8 kHz and 16 kHz |
| `empty_user_turn` | `EmptyUserTurnConfig()` | |
| `filter_incomplete_user_turns` | False | Deprecated since 1.2.0 |

Source: [llm_response_universal.py L142–222](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/processors/aggregators/llm_response_universal.py)

**Start strategies (VERIFIED)**
- `VADUserTurnStartStrategy` starts the turn on `VADUserStartedSpeakingFrame`. — [vad_user_turn_start_strategy.py](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/turns/user_start/vad_user_turn_start_strategy.py)
- `TranscriptionUserTurnStartStrategy` (`use_interim=True` by default) starts a turn on *any* interim or final transcription. Its docstring frames it as a fallback for when VAD misses soft speech "while the bot is speaking". The code does not check bot state. — [transcription_user_turn_start_strategy.py](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/turns/user_start/transcription_user_turn_start_strategy.py)
- Every start strategy defaults to `enable_interruptions=True`, so a turn start broadcasts an `InterruptionFrame`. — [base_user_turn_start_strategy.py](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/turns/user_start/base_user_turn_start_strategy.py); [llm_response_universal.py `_on_user_turn_started` ~L1601–1627](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/processors/aggregators/llm_response_universal.py)

**Aggregation**
- **Text is appended regardless of turn state (VERIFIED).** `_handle_transcription` appends every non-empty `TranscriptionFrame` to `_aggregation`, whether or not a turn is open. Interim transcripts are not aggregated. — [llm_response_universal.py L1514–1536](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/processors/aggregators/llm_response_universal.py)
- **One message per push (VERIFIED).** `_push_aggregation` writes the aggregated text as **one new `{"role": "user"}` message**, resets the aggregation, and pushes an `LLMContextFrame` to run the LLM. Each inference trigger in a turn writes its own segment. `_full_user_turn_aggregation` concatenates the segments only for the `on_user_turn_stopped` event payload, not for the context. — [llm_response_universal.py L1030–1072, L815–830, L1629–1672](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/processors/aggregators/llm_response_universal.py)

**User resumes speaking: the controller (VERIFIED)**
- `_handle_speech_started` runs on VAD or user start. In an open turn it:
  - clears all stop decisions and resets the inference state
  - fires `on_user_turn_resumed` if the user had stopped or the inference was already triggered.
- On `on_user_turn_resumed` with `inference_triggered=True`, the aggregator does one of two things:
  - **broadcasts an interruption**, which cancels the in-flight LLM and TTS, and marks the answer "voided"
  - if the turn does not interrupt, it broadcasts `UserTurnResponseCancelFrame`, which only withdraws a speculation.
- If no new words follow, the next inference recovers the voided answer through the empty-turn "interrupted" prompt.

Sources: [user_turn_controller.py L438–453](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/turns/user_turn_controller.py); [llm_response_universal.py L1566–1578, L1044–1050](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/processors/aggregators/llm_response_universal.py)

**Turn-end guards (VERIFIED)**
- **No end while speaking.** The controller never ends a turn while the user is audibly speaking: "the decisions stay, and the turn ends once the user stops". — [user_turn_controller.py L676–703](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/turns/user_turn_controller.py)
- **Watchdog.** `user_turn_stop_timeout` (5.0 s) is re-armed by any VAD event, user start or stop, or transcription. On expiry it ends the turn, but only if:
  - a turn is open
  - the user is not speaking
  - no stop strategy has a decision scheduled.

  It fires `on_user_turn_stop_timeout`. — [user_turn_controller.py L705–723](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/turns/user_turn_controller.py)

**`TurnAnalyzerUserTurnStopStrategy` (the default stop path), VERIFIED**
- **What it waits for.** After `VADUserStoppedSpeakingFrame` it runs Smart Turn (`analyze_end_of_turn`). If the result is COMPLETE, it still waits for transcript text (`wait_for_transcript=True` by default) and then fires on the first of:
  - (a) a transcript with `finalized=True`, or a `TranscriptionFinalizedFrame`
  - (b) an STT safety-net deadline of `frame.timestamp − stop_secs + ttfs_p99_latency`, anchored to the real end of speech.
- **New speech** (a VAD start) discards any pending end-of-turn, including collected text.
- **Interim transcripts** clear the "finalized" flag.
- **Fallback.** If a transcript arrives with no VAD stop, the turn is assumed complete after `stt_timeout − stop_secs`.

Source: [turn_analyzer_user_turn_stop_strategy.py](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/turns/user_stop/turn_analyzer_user_turn_stop_strategy.py)

**STT p99 values and late-transcript fixes**
- **Per-service p99 table (VERIFIED).**

| Fallback or service | `ttfs_p99_latency` (s) |
|---|---|
| `DEFAULT_TTFS_P99` (fallback) | 1.0 |
| Deepgram | 0.35 |
| Soniox | 0.35 |
| ElevenLabs Realtime | 0.41 |
| AssemblyAI | 0.42 |
| Gemini | 0.60 |
| Speechmatics | 0.74 |
| Cartesia | 0.81 |
| Gladia | 1.49 |
| Google | 1.57 |
| OpenAI Realtime | 1.66 |
| Azure | 1.80 |
| OpenAI | 2.01 |
| ElevenLabs (batch) | 2.01 |
| Deepgram Flux | 1.00 |
| Whisper (local) | 1.0 |

  The file says to measure your own value with `pipecat-ai/stt-benchmark` and pass it as `ttfs_p99_latency=`. — [services/stt_latency.py L37–77](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/services/stt_latency.py)
- **Transcript slower than the p99 window (VERIFIED).** Since 1.0.0 (2026-04-14, PR #4283), the turn stops as soon as the late transcript arrives. Before that it fell through to the 5 s `user_turn_stop_timeout`. — [CHANGELOG.md](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/CHANGELOG.md)
- **Stale state across turns (VERIFIED).** Since 0.0.106 (2026-03-18, PR #4057), stop strategies reset at both turn start and turn stop. A stale transcript from the previous turn could otherwise trigger a premature stop in the next turn. — [CHANGELOG.md](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/CHANGELOG.md)
- **Old mechanism (VERIFIED).** In 0.0.66 (2025-05-02), `LLMUserAggregatorParams.aggregation_timeout` was lowered from 1.0 s to 0.5 s. It existed to "include these additional transcriptions with the first one because it's part of the user turn". That parameter is no longer in the current params class, and the mechanism is replaced by the p99-based wait above. — [CHANGELOG.md](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/CHANGELOG.md); [llm_response_universal.py L142–222](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/processors/aggregators/llm_response_universal.py)

**Other stop strategies (VERIFIED)**
- **`SpeechTimeoutUserTurnStopStrategy`.** `user_speech_timeout=0.6` s is a policy floor that "always runs to completion". The STT p99 timer runs in parallel. The turn ends when both are done and a transcript exists. — [speech_timeout_user_turn_stop_strategy.py L49–52](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/turns/user_stop/speech_timeout_user_turn_stop_strategy.py)
- **`FilterIncompleteUserTurnStrategies` (LLM-gated end of turn).** The LLM prefixes each reply with ● (complete), ◐ (incomplete short) or ○ (incomplete long). Only ● ends the turn.
  - `UserTurnCompletionConfig`: `incomplete_short_timeout=5.0`, `incomplete_long_timeout=10.0`. On expiry the LLM is re-prompted.
  - A ◐ or ○ marker is written to context as its own assistant message; the spoken reply is suppressed.

  Sources: [user_turn_strategies.py](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/turns/user_turn_strategies.py); [user_turn_completion.py L164–179](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/turns/user_turn_completion.py); [llm_response_universal.py ~L2765–2790](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/processors/aggregators/llm_response_universal.py)
- **`ClassifierUserTurnStrategies`.** An external text classifier is added *on top of* Smart Turn. Defaults: `short_timeout=5.0`, `long_timeout=10.0`, `classification_timeout=1.0`. — [user_turn_strategies.py](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/turns/user_turn_strategies.py)

**Consecutive user messages (VERIFIED by grep of adapter comments)**
- The Anthropic, Bedrock and Perplexity adapters "merge consecutive messages with the same role" when sending. The universal `LLMContext` itself stores them separately. — [adapters/llm/services/anthropic_adapter.py ~L219](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/adapters/llm/services/anthropic_adapter.py); [bedrock_adapter.py ~L242](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/adapters/llm/services/bedrock_adapter.py)

**Realtime mode (VERIFIED)**
- With `realtime_service_mode=True`, the user message is written when the assistant response starts. The flush is deferred by one `ttfs_p99_latency` window so a late transcript can land. — [llm_response_universal.py ~L1345–1370](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/processors/aggregators/llm_response_universal.py)

### Inferences
- **Default sequence for "user pauses, bot starts answering, user continues":**
  1. Turn 1 ends and the LLM starts.
  2. The user speaks again. The VAD start, after `start_secs` 0.2 s, starts turn 2 and broadcasts an interruption: the LLM is cancelled and TTS stops.
  3. The assistant aggregator records only the words already played (see Q4), possibly none.
  4. Turn 2's text becomes a second user message, and the LLM runs on `[..., user1, (partial assistant), user2]`.

  Pipecat does not "cancel and merge into one message". The provider adapter may merge adjacent user messages if no assistant text intervenes. This is my reading of the code paths above, not a documented guarantee.
- **The same continuation never reaches the LLM in two cases:**
  - it arrives *before* the turn-end decision: VAD restart clears the decisions
  - it arrives inside the Smart Turn INCOMPLETE window: Smart Turn waits up to its 3 s silence fallback.
- **Merging that does happen.** With an LLM gate (`FilterIncompleteUserTurnStrategies`), the turn stays open after inference. The continuation is still a separate message, but the turn is one event.
- **Design option for our port.** To merge text truly, a port could pop the last user message on resume when no assistant text was spoken. Pipecat does not do this.

### Gaps
- I did not read `docs.pipecat.ai` pages on turn strategies; the source docstrings were used instead. The docs site may describe recommended patterns not visible in code.
- I did not trace the LLM service's cancellation path line by line (`InterruptionFrame` handling in `LLMService`). "The LLM is cancelled" rests on the documented `broadcast_interruption` semantics and the `EmptyUserTurnConfig` docstring: "Your response was cut off there".

---

## Q2. Smart Turn integration: parameters, VAD settings, accuracy (incl. Vietnamese), inference time

### Takeaway
Pipecat bundles `smart-turn-v3.2-cpu.onnx` (8.3 MB). It runs only after Silero VAD reports a stop (`VADParams.stop_secs` 0.2 s) and treats probability > 0.5 as "complete".

If the result is "incomplete", Smart Turn's own `stop_secs` (3 s) of silence forces the turn to end. The 5 s controller watchdog is a further backstop.

Published v3.2 accuracy is 92.6% overall (CPU int8) but only **79.4% for Vietnamese (CPU) / 82.5% (GPU fp32)**, the lowest of 23 languages, with the highest missed-end rate. CPU inference is about 12–95 ms depending on instance.

### Cited Findings

**Smart Turn parameters**
- **`SmartTurnParams` defaults (VERIFIED):** `stop_secs=3` (maximum silence before ending the turn), `pre_speech_ms=500`, `max_duration_secs=8`. The effective pre-speech window adds VAD `start_secs`: `pre_speech_ms + vad_start_secs*1000`. Audio longer than 8 s keeps the last 8 s. — [audio/turn/smart_turn/base_smart_turn.py L27–43, L215–234](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/audio/turn/smart_turn/base_smart_turn.py)
- **Silence fallback (VERIFIED).** Silence is counted from audio frames flagged non-speech once speech has started. When `silence_ms >= stop_secs*1000`, the state becomes COMPLETE "due to stop_secs". — [base_smart_turn.py L100–150](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/audio/turn/smart_turn/base_smart_turn.py)
- **`LocalSmartTurnAnalyzerV3` (VERIFIED):**
  - defaults to the bundled `smart-turn-v3.2-cpu.onnx`
  - `cpu_count=1`, used as ONNX `intra_op_num_threads`
  - pads or truncates input to 8 s, keeping the end
  - `prediction = 1 if probability > 0.5`

  — [local_smart_turn_v3.py L29–73, L139–183](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/audio/turn/smart_turn/local_smart_turn_v3.py); bundled file `audio/turn/smart_turn/data/smart-turn-v3.2-cpu.onnx` (8.3 MB, VERIFIED by listing)
- **Bundled version history (VERIFIED).** Bundled weights were updated to v3.2 in 0.0.99 (2026-01-13), with "better handling of short utterances, and is more robust against background noise". — [CHANGELOG.md](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/CHANGELOG.md)

**VAD parameters**
- **`VADParams` defaults (VERIFIED):** `confidence=0.7`, `start_secs=0.2`, `stop_secs=0.2`, `min_volume=0.6`. — [audio/vad/vad_analyzer.py L25–60](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/audio/vad/vad_analyzer.py)
- **History (VERIFIED).** VAD `stop_secs` changed from 0.8 s to 0.2 s in 0.0.102 (2026-02-10, PR #3659) so STT can finalise sooner. Since 0.0.108 (2026-03-27), turn stop strategies warn when `stop_secs` ≠ 0.2 or `stop_secs` ≥ STT p99. — [CHANGELOG.md](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/CHANGELOG.md); warning code in [turn_analyzer_user_turn_stop_strategy.py](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/turns/user_stop/turn_analyzer_user_turn_stop_strategy.py)
- **Docs page (VERIFIED (fetch summary)).** For VAD `stop_secs`, "We recommend 0.2 seconds, which is the default value". It gives SmartTurnParams defaults 3.0, 500.0 and 8.0, calls Smart Turn the default stop strategy since v0.0.102, and says inference runs "on low-cost cloud instances in under 100ms". — [docs.pipecat.ai Smart Turn overview](https://docs.pipecat.ai/server/utilities/smart-turn/smart-turn-overview)
- **Conflict.** Daily's primer (first written Feb 2025, updated Jun 2026 per the page) still lists `VAD_STOP_SECS = 0.8`. That contradicts the current source (0.2). — [Voice AI & Voice Agents primer](https://voiceaiandvoiceagents.com/) (VERIFIED (fetch summary)); contradicted by [vad_analyzer.py](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/audio/vad/vad_analyzer.py)

**Smart Turn model (smart-turn README, VERIFIED)**
- v3.2, BSD 2-clause.
- 23 languages, **including Vietnamese**.
- CPU int8 model about 8 MB; GPU fp32 about 32 MB, "around 1%" more accurate.
- Input: 16 kHz mono, up to 8 s, front-padded with zeros.
- If the user speaks again before inference finishes, "re-run Smart Turn on the entire turn recording".
- About 65 ms on a Pipecat Cloud 1x instance.

Source: [smart-turn README](https://github.com/pipecat-ai/smart-turn/blob/4e12f2bbef04e47c348836f57100885f6973a5ae/README.md)

**Published v3.2 accuracy (VERIFIED: raw benchmark files downloaded and read)**

Test set: 31,527 samples, 23 languages. Datasets include `chirp3_*`, `human_5`, `human_convcollector_1`, `liva_1`, `midcentury_1`, `mundo_1`, `orpheus_*` and `rime_2`. The CPU report was generated 2026-01-07. Accuracy + FPR + FNR sum to 100%, so FPR and FNR are shares of all samples. "Positive" is "complete" (the model predicts 1 for COMPLETE), so FP means a premature cut-off and FN means a missed end of turn.

| Model | Scope | Accuracy | FPR | FNR | F1 |
|---|---|---|---|---|---|
| CPU (int8) | Overall | 92.63% | 4.73% | 2.64% | 0.927 |
| CPU (int8) | English (n=7,820) | 94.26% | 3.75% | 1.99% | |
| CPU (int8) | Chinese (n=929) | 85.79% | | 9.26% | |
| CPU (int8) | Vietnamese (n=1,004) | **79.38%** (lowest of 23) | 8.86% | **11.75%** (highest) | 0.786 |
| GPU (fp32) | Overall | 93.71% | 3.51% | 2.78% | |
| GPU (fp32) | English | 94.71% | | | |
| GPU (fp32) | Chinese | 90.53% | | | |
| GPU (fp32) | Vietnamese | **82.47%** | 9.56% | 7.97% | 0.826 |

- CPU best languages: Korean 96.96%, Turkish 96.79%, German 96.37%.
- CPU next-worst after Vietnamese: Marathi 82.43% (FPR 15.12%) and Bengali 83.80%.

Sources: [HF benchmarks/smart-turn-v3.2-cpu.md](https://huggingface.co/pipecat-ai/smart-turn-v3/blob/main/benchmarks/smart-turn-v3.2-cpu.md); [HF benchmarks/smart-turn-v3.2-gpu.md](https://huggingface.co/pipecat-ai/smart-turn-v3/blob/main/benchmarks/smart-turn-v3.2-gpu.md)

**Other results and blog posts**
- **v3.0 Vietnamese (SNIPPET/UNVERIFIED).** Vietnamese scored 81.27% (FP 14.84%, FN 3.88%, n=1,004) in the v3.0 announcement. The repo also has `benchmarks/smart-turn-v3.0.md` and v3.1 CPU and GPU files, which I did not open. — [Daily v3 announcement](https://www.daily.co/blog/announcing-smart-turn-v3-with-cpu-inference-in-just-12ms/) (search snippet)
- **v3.2 blog (VERIFIED (fetch summary)).** Dated 7 Jan 2026. Short utterances are "miscategorized 40% less often". The headline says "40% better accuracy", which is a looser framing. It gives no per-language table and points to the HF benchmarks folder. — [Daily v3.2 blog](https://www.daily.co/blog/smart-turn-v3-2-handling-noisy-environments-and-short-responses/)
- **Smart Turn v3 latency (VERIFIED (fetch summary); post dated 11 Sep 2025; includes preprocessing):**

| Hardware | Latency |
|---|---|
| AWS c7a.2xlarge (CPU) | 12.6 ms |
| AWS c8g.2xlarge (CPU) | 15.2 ms |
| Modal, 6 cores (CPU) | 17.7 ms |
| AWS t3.2xlarge (CPU) | 33.8 ms |
| AWS c8g.medium (CPU) | 59.8 ms |
| AWS t3.medium (CPU) | 94.8 ms |
| NVIDIA L40S | 3.3 ms |
| NVIDIA T4 | 6.6 ms |

  (v2 on the same c7a.2xlarge CPU: 450.6 ms.) — [Daily v3 announcement](https://www.daily.co/blog/announcing-smart-turn-v3-with-cpu-inference-in-just-12ms/)
- **HF model card (VERIFIED (fetch summary)).** Whisper Tiny encoder plus linear classifier, 8M parameters. Lists `smart-turn-data-v3.1-train` (270k rows) and `-test` (31.5k rows). No accuracy figures on the card itself. — [HF model card](https://huggingface.co/pipecat-ai/smart-turn-v3)

### Inferences
- **Default end-of-turn timing (derived from code, not measured):**
  - **Smart Turn says complete:** about 0.2 s VAD silence + about 15–65 ms inference + the transcript wait. The wait is about 0 s if the STT finalises, otherwise up to p99 − 0.2 s; Deepgram would add about 0.15 s.
  - **Smart Turn says incomplete:** silence is counted from the VAD stop, so the turn ends after about 0.2 + 3.0 ≈ 3.2 s of silence (plus the transcript wait).
- **Vietnamese risk.** The FNR of 11.75% (CPU) means about 1 in 8 Vietnamese samples misses the end of turn, so many Vietnamese turns would fall to the 3 s silence fallback (slow, but not a cut-off). The FPR of 8.86% means premature cut-offs about 2× English. The GPU fp32 model narrows the FNR to 7.97%. Our own Vietnamese reminiscence speech (older speakers, long pauses) is out of distribution for this test set. Benchmark it before relying on Smart Turn for Vietnamese.
- **Reminiscence users.** Smart Turn `stop_secs` 3 s is the main lever for users who pause for a long time. Pipecat does not tune it per language.

### Gaps
- I did not open the v3.0 or v3.1 benchmark files, so the v3.0 → v3.2 Vietnamese trend is snippet-only.
- No published Smart Turn results on elderly, emotional or long-pause speech.
- No Smart Turn latency table for v3.2 specifically: the latency table is for v3.0, and the 65 ms figure is from the README.

---

## Q3. Interruptions: strategies, `allow_interruptions`, backchannels, false-interruption handling

### Takeaway
In 1.x, interruptions are a property of the user turn start. Any start strategy with `enable_interruptions=True` (the default) broadcasts an `InterruptionFrame` when it starts a turn. With default settings, any VAD-detected sound of 0.2 s or more (a cough, a "mm-hm") interrupts the bot.

- `allow_interruptions` and `interruption_strategies` were removed in 1.0.0.
- `MinWordsInterruptionStrategy` became the opt-in `MinWordsUserTurnStartStrategy(min_words=N)`, which has no default N and must replace the VAD start strategy to take effect.
- Pipecat does **not** resume the bot's interrupted speech after a false interruption. Instead, an empty turn (no transcript) that interrupted the bot makes the LLM "briefly ask them to repeat", at most once in a row.
- A `UserBackchannelFrame` path exists (1.13.0) that keeps "mhm" out of context without interrupting, but no built-in component produces it.

### Cited Findings

**Removed and deprecated controls (VERIFIED)**
- **1.0.0 (2026-04-14, PR #4228)** removed:
  - `allow_interruptions` from `PipelineParams`, `StartFrame` and `FrameProcessor`: "Interruptions are now always allowed by default. Use `LLMUserAggregator`'s `user_turn_strategies` / `user_mute_strategies`".
  - the `interruption_strategies` parameter
  - the `pipecat.audio.interruptions` module (`BaseInterruptionStrategy`, `MinWordsInterruptionStrategy`). The replacement is `MinWordsUserTurnStartStrategy`.
  - `STTMuteFilter`, replaced by `pipecat.turns.user_mute` strategies.

  — [CHANGELOG.md](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/CHANGELOG.md)
- **Earlier history (VERIFIED):**
  - `MinWordsInterruptionStrategy` was introduced in 0.0.69 (2025-06-02).
  - `allow_interruptions` default became `True` in 0.0.71/0.0.70 (June 2025).
  - `PipelineParams.allow_interruptions` was deprecated in 0.0.99 (2026-01-13). The migration example disables interruptions with `TranscriptionUserTurnStartStrategy(enable_interruptions=False)`.

  — [CHANGELOG.md](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/CHANGELOG.md)

**`MinWordsUserTurnStartStrategy` (VERIFIED)**
- Constructor: `__init__(*, min_words: int, use_interim: bool = True)`. `min_words` is required.
- While the bot is speaking (tracked by `BotStarted` / `BotStoppedSpeakingFrame`), the threshold is `min_words`. Otherwise it is **1**.
- Words are counted by whitespace; each Chinese or Japanese character counts as one word. Vietnamese is space-separated by syllable, so each syllable counts as a word (my inference from the counting rule).
- If the threshold is not met, it calls `trigger_reset_aggregation()`, so the short utterance's text is **dropped** from the aggregation.

Source: [min_words_user_turn_start_strategy.py L35–116](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/turns/user_start/min_words_user_turn_start_strategy.py)

**Mute strategies (VERIFIED by listing)**
- Available: `AlwaysUserMuteStrategy`, `FirstSpeechUserMuteStrategy`, `FunctionCallUserMuteStrategy`, `MuteUntilFirstBotCompleteUserMuteStrategy`.
- Default `user_mute_strategies` is an empty list. — [turns/user_mute/](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/turns/user_mute/); [llm_response_universal.py L213](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/processors/aggregators/llm_response_universal.py)

**Empty turns as false interruptions (VERIFIED)**
- `EmptyUserTurnConfig` (added 1.12.0, 2026-09-25) defaults:
  - `interrupted_prompt` = "The user may have said something while you were responding, but it was not recognized. Your response was cut off there, and the conversation only includes the part they heard, which may be none of it. Briefly ask them to repeat what they said, and repeat any question of yours they may have missed."
  - `idle_prompt=None`: an empty turn while the bot was idle stays unanswered.
  - `max_consecutive_recoveries=1`
- The docstring names "a cough, background noise, or speech the STT could not recognize" as typical triggers.
- The prompt is appended as a `developer` message and the LLM runs. This is skipped if the user is muted or a function call is in progress.

Sources: [turns/empty_user_turn.py](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/turns/empty_user_turn.py); [llm_response_universal.py L1826–1870](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/processors/aggregators/llm_response_universal.py)

**Backchannels**
- **`UserBackchannelFrame` (VERIFIED).** Added in 1.13.0 (2026-10-18, PR #6093) "for a short acknowledgment the user says while the bot talks, such as 'mhm'. It is pushed in place of a transcription, so the bot keeps talking and the acknowledgment stays out of the LLM context". The aggregator fires `on_user_backchannel` only. — [CHANGELOG.md](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/CHANGELOG.md); [frames/frames.py L788–806](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/frames/frames.py); [llm_response_universal.py L970–974](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/processors/aggregators/llm_response_universal.py)
- **No built-in producer (VERIFIED by grep).** In `src/` and `examples/`, `UserBackchannelFrame` appears only in its definition, the user aggregator and the RTVI observer. Detection must come from a custom processor or a service.
- **Bot-side backchannels (VERIFIED).** `BotBackchannelFrame` / `TextType.BACKCHANNEL` were added in the same release. They are stay out of context, and "interruptions don't cut it off unless the frame is made interruptible". — [CHANGELOG.md](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/CHANGELOG.md)

### Inferences
- **Default behaviour on "mm-hm" while the bot talks:**
  1. VAD start (0.2 s) starts a turn and interrupts. TTS stops and the partial assistant text is saved.
  2. The STT then transcribes "mm-hm", which becomes a user message, and the LLM answers it.
  3. If the STT returns nothing, the empty-turn prompt makes the bot ask the user to repeat.

  So in a default Pipecat pipeline, both backchannels and coughs are costly.
- **Avoiding that in Pipecat** requires all of:
  - replacing the VAD start strategy with `MinWordsUserTurnStartStrategy(min_words≥2–3)`, which costs STT latency on real barge-ins (you wait for an interim transcript)
  - a custom backchannel classifier that pushes `UserBackchannelFrame`.
- **"Resume after false interruption" does not exist in Pipecat.** It recovers by re-prompting, not by resuming playback. (LiveKit's `resume_false_interruption` is a different design; not covered here.)

### Gaps
- I did not check whether any STT service integration (for example Deepgram Flux or Speechmatics) emits `UserBackchannelFrame`. The grep covered `src/`, and nothing emitted it.
- No published Pipecat measurements of false-interruption rates.

---

## Q4. How interrupted assistant text is stored in context

### Takeaway
Only text the user heard is written.

- **TTS services with word timestamps:** `TTSTextFrame`s are released word by word, in sync with the audio, by the output transport. On interruption, the aggregator closes the turn with whatever words had already passed.
- **TTS services without word timestamps:** sentence text is queued *behind its audio*, so a sentence cut mid-playback is likely dropped whole.

The context records the LLM's original text (including tags) for the spoken span, not the TTS-transformed text. The turn is reported with `interrupted=True`. No marker such as "[interrupted]" is written into the message.

### Cited Findings
- **Interruption handling in `LLMAssistantAggregator._handle_interruptions` (VERIFIED).** `InterruptionFrame` is a system frame, so it "jumps ahead of the text frames already waiting in our queue. The user already heard those words. Instead of closing the turn now, queue a frame behind them, so they are added to this turn before it closes." The turn then closes through `_trigger_assistant_turn_stopped(interrupted=True)`, which writes the aggregation as the assistant message and emits `on_assistant_turn_stopped` with `interrupted=True`. — [llm_response_universal.py L2318–2341, L2923–2955](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/processors/aggregators/llm_response_universal.py)
- **What gets written (VERIFIED).** `_handle_text` appends `frame.raw_text` (the text "as the LLM wrote it") when present, else `frame.text`, for frames with `append_to_context`. Transcription frames are skipped. — [llm_response_universal.py ~L2725–2762](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/processors/aggregators/llm_response_universal.py)
- **No word timestamps (VERIFIED).** The source comment says services without word timestamps "get the original (non-transformed) text after the TTS generation has completed. This way, if we are interrupted, the text is not added to the assistant context". The `TTSTextFrame` is appended to the audio context after the audio. — [services/tts_service.py L2025–2060](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/services/tts_service.py)
- **Word-tracking architecture doc (VERIFIED).** The provider streams "word-timestamp events containing **only the words it actually spoke**". `TextSegmentMap`, `WordCompletionTracker` and `AggregatedFrameSequencer` map each spoken word back to the LLM's span, so the context keeps the LLM's tags. On interruption the sequencer is cleared. Before this design, skipped frames such as code blocks could reach context ahead of spoken text, so "text that was never spoken could still be recorded". — [docs/architecture/word-trecking/README.md](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/docs/architecture/word-trecking/README.md)
- **Empty-turn prompt wording (VERIFIED).** It tells the LLM "the conversation only includes the part they heard, which may be none of it". This confirms the design intent. — [turns/empty_user_turn.py](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/turns/empty_user_turn.py)
- **Primer guidance (VERIFIED (fetch summary)).** "Usually, you want the conversation context to match what the user actually heard." It also says: "Use these word-level timestamps to buffer and assemble assistant message text that matches the audio heard by the user." — [Voice AI & Voice Agents primer](https://voiceaiandvoiceagents.com/)

### Inferences
- **Granularity depends on the TTS.** It is word-level with timestamped TTS (Cartesia, ElevenLabs websocket and similar) and sentence-level otherwise. For our design: with a non-timestamped TTS, a long sentence cut halfway leaves the LLM unaware it said any of it.
- **No interruption marker.** Pipecat does not annotate the message as interrupted, so the LLM only sees a truncated reply. Any "you were cut off" cue must be added by the app, for example from the `on_assistant_turn_stopped(interrupted=True)` event.

### Gaps
- I did not trace `BaseOutputTransport` to confirm that `TTSTextFrame`s are released at audio-play time (PTS clock queue) rather than at receipt. The word-tracking doc says progress frames "carry a PTS and travel the transport's clock queue".

---

## Q5. User idle handling and re-prompting

### Takeaway
`UserIdleProcessor` was deprecated in 0.0.100 (Jan 2026) and removed in 1.0.0. Idle detection now lives in `UserIdleController` inside `LLMUserAggregator`, through `user_idle_timeout`, which defaults to **0 (off)**.

The timer starts at `BotStoppedSpeakingFrame` and fires `on_user_turn_idle` once per bot utterance. The escalation pattern lives in the app; the official example uses 5 s with three steps (gentle check, direct check, goodbye and end).

### Cited Findings
- **History (VERIFIED).**
  - 0.0.54 (2025-01-27): retry callback `(processor, retry_count) -> bool` added to `UserIdleProcessor`.
  - 0.0.100 (2026-01-20, PR #3482): `UserIdleController` added and `UserIdleProcessor` deprecated.
  - 1.0.0: `UserIdleProcessor` removed.

  — [CHANGELOG.md](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/CHANGELOG.md)
- **Timer behaviour (VERIFIED).**
  - Either timer starts on `BotStoppedSpeakingFrame` and is cancelled by `UserStartedSpeakingFrame` or `BotStartedSpeakingFrame`.
  - "Each fires once per start". The bot speaking again restarts it, and so does a "silent" LLM reply.
  - It is suppressed during a user turn.
  - A synchronous function call pauses it.
  - Background work (async function calls) switches to the separate `user_waiting_timeout` / `on_user_waiting`.
  - `UserIdleTimeoutUpdateFrame` changes the timeout live.

  — [turns/user_idle_controller.py](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/turns/user_idle_controller.py)
- **Defaults (VERIFIED).** `user_idle_timeout=0` and `user_waiting_timeout=0` (both disabled). — [llm_response_universal.py L216–217](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/processors/aggregators/llm_response_universal.py)
- **Escalation example (VERIFIED).** `examples/turn-management/turn-management-detect-user-idle.py` uses `user_idle_timeout=5.0`:
  1. Retry 1: developer message "The user has been quiet. Politely and briefly ask if they're still there." via `LLMMessagesAppendFrame(run_llm=True)`.
  2. Retry 2: "The user is still inactive. Ask if they'd like to continue our conversation."
  3. Retry 3: `TTSSpeakFrame("It seems like you're busy right now. Have a nice day!")` then `EndWorkerFrame()`.

  The counter resets when the user speaks. — [turn-management-detect-user-idle.py L40–75, L121–157](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/examples/turn-management/turn-management-detect-user-idle.py)
- **Wait reassurance (VERIFIED).** `WaitReassuranceLLMExtension` gives a remark while the user waits on background work. After `interval_secs` of quiet it appends a prompt and runs the LLM, which may answer with `silent_mark` to say nothing. — [turns/wait_reassurance/llm_extension.py](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/turns/wait_reassurance/llm_extension.py)
- **Incomplete-turn re-prompts (VERIFIED).** With the LLM turn-completion gate, a ◐ or ○ verdict re-prompts after 5 s or 10 s (`UserTurnCompletionConfig`). This is a second, "user trailed off mid-thought" form of idle re-prompt. — [user_turn_completion.py](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/turns/user_turn_completion.py)

### Inferences
- **Two distinct silences.** Pipecat separates "user said nothing after the bot finished" (idle) from "user stopped mid-thought" (incomplete marker with its own timeouts). For reminiscence, the second matters more and needs much longer timeouts than 5 s and 10 s.

### Gaps
- No Pipecat guidance on idle timeouts for older or slow speakers.

---

## Q6. Speculative and early LLM generation

### Takeaway
Since 1.9.0 (2026-09-10), Pipecat can answer an STT service's **eager end-of-turn** prediction. Supported services are Deepgram Flux, Deepgram Flux on SageMaker and Cartesia Turns, enabled with `enable_eager_end_of_turn=True`.

How it works:
- Inference runs on a *provisional* copy of the context.
- A `SpeculationGate` inside the LLM service holds the response until the turn is confirmed.
- The response is discarded if the user resumes, the committed transcript differs (`NormalizedMatch` by default), or 5 s pass without a commit.
- Unconfirmed responses never reach the user or the context, and tool calls are not executed.

Smart Turn itself has no eager or speculative mode.

### Cited Findings
- **Release note (VERIFIED).** 1.9.0, PR #5625: a response is "generated from a service's predicted end of turn and held until the turn is confirmed"; "An unconfirmed turn never reaches the user or the LLM context, and tool calls are never executed for one". — [CHANGELOG.md](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/CHANGELOG.md)
- **`EagerUserTurnStrategies` (VERIFIED).**
  - `match_policy` defaults to `NormalizedMatch`, which ignores capitalisation and punctuation; `ExactMatch` is optional.
  - `speculation_timeout=5.0`.
  - It *replaces* the detector chain, so no local Smart Turn runs alongside it.

  — [user_turn_strategies.py](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/turns/user_turn_strategies.py); [user_stop/eager_user_turn_stop_strategy.py](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/turns/user_stop/eager_user_turn_stop_strategy.py)
- **Three withdrawal paths (VERIFIED).** The strategy withdraws when:
  - the user resumes (the service cancels the eager end of turn)
  - the transcript mismatches
  - `speculation_timeout` passes.

  Each emits `UserTurnResponseCancelFrame`. "The user message written to the context is always the committed transcript, never the eager one." — [eager_user_turn_stop_strategy.py](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/turns/user_stop/eager_user_turn_stop_strategy.py)
- **`SpeculationGate` states (VERIFIED).**
  - OPEN, HOLDING, DROPPING.
  - It holds from `LLMFullResponseStartFrame`.
  - `UserStoppedSpeakingFrame` releases the response; `UserTurnResponseCancelFrame` discards it.
  - Only one speculation can be in flight.

  — [turns/speculation_gate.py](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/turns/speculation_gate.py)
- **Provisional context (VERIFIED).** `_run_speculative_inference` builds `LLMContext(messages=[*context.messages, user(speculated text)])` and pushes `LLMContextFrame(speculation=True)`. The real context is untouched. — [llm_response_universal.py ~L1674–1722](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/processors/aggregators/llm_response_universal.py)
- **Service mixin (VERIFIED).** `EagerEndOfTurnSTTServiceMixin` defaults to `enable_eager_end_of_turn=False`. — [turns/eager_end_of_turn_mixin.py](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/turns/eager_end_of_turn_mixin.py)
- **Gated stop strategies and inference timing (VERIFIED).** With an LLM-gated or classifier-gated stop strategy, the controller starts inference as soon as every non-gated stop strategy has decided, *before* the turn officially ends. The LLM's marker (or the classifier) then confirms or holds the turn. This effectively overlaps the "is the user done?" check with generation. — [user_turn_controller.py docstring and L612–665](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/turns/user_turn_controller.py)

### Inferences
- **Usefulness for us.** Speculation only pays off where the STT exposes an eager end of turn, and our current stack would need Deepgram Flux or Cartesia Turns to use it. The pattern itself is portable:
  - a provisional context
  - a held response
  - normalised transcript matching
  - a timeout
  - one speculation at a time.

### Gaps
- No published Pipecat numbers for latency saved by eager end of turn. The changelog gives a related figure: "up to 0.5 seconds" saved by `ExternalUserTurnStopStrategy` ending on a finalised Flux transcript (1.16.0, PR #6541).

---

## Q7. Published latency numbers and guidance

### Takeaway
Pipecat-adjacent guidance is inconsistent. The current Daily primer says **1,500 ms voice-to-voice** is "an important target" and shows a sample budget totalling 1,293 ms. Older Daily material (search snippets only) says **800 ms median**.

Pipecat 1.9.0 added a `LatencyBreakdown` that attributes each part of user-to-bot latency. Its changelog example totals 1.044 s, of which 0.200 s is the VAD `stop_secs` wait.

### Cited Findings
- **Primer target and budget (VERIFIED (fetch summary)).** The primer (first written Feb 2025, updated Jun 2026) says: "1,500 ms voice-to-voice latency is an important target to aim for". Budget table:

| Stage | ms |
|---|---|
| Transcription and endpointing | 300 |
| LLM TTFB | 650 |
| Sentence aggregation | 20 |
| TTS TTFB | 120 |
| Network, codec and device (combined) | about 200 |
| **Total** | **1,293** |

  The prose says "about 1,200 ms". The primer also says Smart Turn classifies in "~30ms on a typical cloud vCPU" and "we're making turn decisions in ~250ms from the time a user pauses". — [Voice AI & Voice Agents primer](https://voiceaiandvoiceagents.com/)
- **800 ms target (SNIPPET/UNVERIFIED).**
  - Daily's June 2025 advice: aim for 800 ms median voice-to-voice "eventually"; 1,500 ms is acceptable for a proof of concept.
  - Daily has reported Pipecat agents at 500 ms voice-to-voice with all models co-hosted on a GPU cluster.

  — [Daily "advice on building voice AI in June 2025"](https://www.daily.co/blog/advice-on-building-voice-ai-in-june-2025/) (search snippet); [AI Engineer talk](https://www.ai.engineer/talks/IA4lZjh9sTs-pipecat-cloud-enterprise-voice-agents-built-on) (search snippet)
- **`LatencyBreakdown` (VERIFIED).** 1.9.0 (2026-09-10, PR #5445) added `LatencyBreakdown.contributions`. Example output:

| Component | Time | Attributed to |
|---|---|---|
| Endpointing wait | 0.200 s | config: VAD `stop_secs` |
| Transcription | 0.125 s | Deepgram |
| LLM inference | 0.336 s | OpenAI |
| Turn completion | 0.024 s | config |
| Speech synthesis | 0.359 s | Cartesia |
| **Total** | **1.044 s** | |

  — [CHANGELOG.md](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/CHANGELOG.md)
- **STT p99 values (VERIFIED).** These double as the worst-case transcript wait after end of speech; see the table in Q1. — [services/stt_latency.py](https://github.com/pipecat-ai/pipecat/blob/d11d5ea762c8c751c8092da56846598312f00d0d/src/pipecat/services/stt_latency.py)

### Inferences
- **What to quote.** For a cascaded stack, a realistic Pipecat-default user-to-bot time is about 1.0–1.3 s (changelog example and primer budget). Daily's own target has moved between 800 ms and 1,500 ms across documents. Treat 800 ms as aspirational, and cite the dated source when quoting either figure.

### Gaps
- I could not locate an official docs.pipecat.ai page stating a single voice-to-voice target. The 800 ms figures are snippet-only.
- The primer's last 35% of text was not read (fetch truncated at 100k characters).
