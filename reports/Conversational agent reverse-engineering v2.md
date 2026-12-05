# Voice Agent Reverse-Engineering & Architecture Dossier for Posthumous

**Date:** 5 December 2026  
**Target bar:** Two humans talking seamlessly — zero friction, natural listening, turn-taking, barge-in, thinking cues, prosody continuity, −16 LUFS loudness parity, and voice-to-voice time-to-first-audio (TTFA) **≤ 1.2 s p50 / ≤ 2.0 s p95** — while strictly obeying every Posthumous invariant (AGENTS.md Invariants 1–8, ADR 0005, ADR 0007, ADR 0011).

**Core thesis:** Posthumous's grounding-first cascade (`retrieve → plan → verify → entail → relevance → style → verified TTS`) is architecturally sound and **cannot** be replaced by end-to-end speech-to-speech (S2S) models (OpenAI Realtime, Gemini Live, Moshi) because S2S bypasses schema-validated citation verification before speech leaves the server (Invariants 4 & 5). Elite 2025–2026 cascaded agents (LiveKit Agents v1.x, Pipecat, Kyutai Unmute, Retell AI, Deepgram Voice Agent) feel indistinguishable from human conversation **not** because their models are magically faster, but because they ruthlessly eliminate **serial waterfalls, audio-thread stalls, false barge-ins, and whole-clip buffering**. Our code audit reveals that Posthumous currently leaves **~1.9–2.8 s of pure mechanical latency** on the table (batch ASR, ~18 serial Postgres round-trips, whole-clip Fish WAV synthesis, `cue.settle()` blocking segment-0 fetch) plus **five concrete acoustic/UX bugs** (thinking-cue self-interruption, unrecognised EN/VI backchannels, main-thread Smart Turn FFT stalls, Fish `normalize` vs `prosody.normalize_loudness` confusion, and hard-step ducking clicks).

---

## 1. Atomic-Level Comparison: Elite 2025–2026 Voice Agents vs Posthumous Today

| Dimension | LiveKit Agents v1.x | Pipecat (Smart Turn v3.2) | OpenAI Realtime / ChatGPT Voice | Kyutai Unmute / Moshi & Sesame CSM | ElevenLabs / Cartesia / Fish / Retell / Deepgram | Posthumous Today (Exact File + Line Citations) | Gap Severity & Root Cause |
|---|---|---|---|---|---|---|---|
| **ASR Transport & Critical-Path Tax** | Streaming WebRTC → Deepgram Nova-3/Flux or Scribe Realtime; partials arrive continuously (~150 ms) | Streaming WS/WebRTC (`STTService` → `LLMContextAggregatorPair`) | Native audio-in over WebRTC/WS; zero separate ASR hop | Unmute: Kyutai Streaming STT with embedded delayed-stream semantic VAD | ElevenLabs Scribe v2 Realtime WS (~150 ms median partial, VAD or manual commit); Deepgram Nova-3 / Soniox VI streaming | **Batch HTTP WAV upload AFTER turn ends:** `use-hands-free.ts:136-149` encodes full 16 kHz WAV via `encodeWavBlob` and POSTs to `/api/v1/talk/[sessionId]/transcribe` (`transcribe/route.ts:36-45`) → batch `scribe_v2` (`elevenlabs.ts:35-81`). Note: `scribeRealtimeToken` is **already implemented** at `elevenlabs.ts:86-102` but unwired! | **CRITICAL (+600–1,100 ms on critical path).** Blocks live partials, blocks speculative retrieval (`T7`), and delays false-barge-in verification up to 6 s (`HOLD_MAX_MS`). |
| **End-of-Turn (EoT) Detection** | Context-aware multimodal `TurnDetector` (reads intonation + transcript + agent's last turn); falls back after ~1 s; `min_delay` 0.5 s / `max_delay` 3.0 s | `LocalSmartTurnAnalyzerV3` (**v3.2** 8 MB int8 ONNX, ~12 ms CPU, ~92.6% acc across 23 langs incl. VI; v3.2 cut short-utterance errors by ~40% vs v3.1); triggered after ~200 ms VAD silence | `semantic_vad` with `eagerness` (`low`/`medium`/`high`/`auto`) scoring semantic completion directly on audio | Moshi: full-duplex parallel streams (~200 ms); Unmute: semantic VAD inside Kyutai STT holding pauses open on hesitations | Deepgram Flux (EoT in STT, ~260 ms p50, EN only); Retell semantic endpointing; ElevenLabs Scribe Realtime VAD commit | Silero VAD v5 (`voice-detector.ts:33-54`) → `Endpointer` (`endpoint.ts:48-65`: `CANDIDATE_MS=400`, `SILENCE_END_MS=1500`, `HESITANT_END_MS=2800`, `INCOMPLETE_END_MS=5000`) → **`smart-turn-v3.1-cpu.onnx`** (`smart-turn.ts:40`). **Runs recursive JS FFT + ONNX WASM synchronously on browser main thread** (`smart-turn.ts:155-260, 289-301`)! | **HIGH.** Still on v3.1 (known short-utterance padding bug); `CANDIDATE_MS=400` + `TAIL_MS=400` (`use-hands-free.ts:15`) + main-thread FFT GC churn (~50k `Float64Array` allocs/call) adds 100–350 ms jitter. |
| **Preemptive / Speculative Execution** | `preemptive_generation` (`preemptive_tts: true`): starts LLM + RAG on interim/candidate transcript; cancels cleanly if user keeps speaking | Supported via interim-transcript speculative RAG/LLM pipelines | Implicitly anticipates end of utterance via continuous stream | Unmute streams LLM tokens directly into streaming TTS | Retell & Vapi speculative RAG on partial ASR commits | **None (`T7` open).** Pipeline does not begin until batch ASR returns final text and client POSTs `/turns` (`talk-room.tsx:163-170, 503`). | **HIGH (+450–900 ms saveable).** Embed (560 ms) + Retrieve (430 ms) + Style load can run speculatively on stable Scribe partials at `CANDIDATE_MS` without touching LLM or committing a turn. |
| **Barge-In & Backchannel Discrimination** | `interruption.mode="adaptive"` (acoustic ML classifier) + `min_duration=0.5s` + `min_words=2` (`min_interruption_words`) + `false_interruption_timeout=1.0–2.0s` + `resume_false_interruption=true` | `VADUserTurnStartStrategy` + `broadcast_interruption()`; custom backchannel filters | Client stops locally on `speech_started`, sends `conversation.item.truncate(audio_end_ms)`; WebRTC auto-truncates | Moshi native overlap; Gemini Live resumed 93% of backchannels in FD-Bench v1.5 | Retell & Deepgram cancel TTS + flush edge buffers + abort LLM; configurable backchannel ignore lists | `endpoint.ts:21-40` has `BARGE_IN_MS=500`, `BARGE_IN_DUCK_MS=250`, `BARGE_IN_GRACE_MS=1000`, `BARGE_IN_RMS_FLOOR=0.008` (-42 dBFS), `BARGE_IN_GAP_FRAMES=1`; `talk-room.tsx:300-343` pauses & resumes via `isNonSpeechTranscript` (`false-barge-in.ts:15-17`, `HOLD_MAX_MS=6000`). **THREE BUGS:** (1) `isNonSpeechTranscript` has **zero EN/VI backchannel word list** (`"yeah"`, `"mm-hm"`, `"ừ"`, `"dạ"`, `"vâng"`) and no `min_words` gate — backchannels kill the story and trigger RAG! (2) `agentSpeaking` (`talk-room.tsx:162`) is `false` during thinking cues (`use-thinking-cue.ts`), causing cue self-interruption! (3) `setDucked` (`talk-room.tsx:262`) snaps `volume = 0.25` instantaneously (audible click). | **CRITICAL UX FRICTION.** Listeners nodding verbally ("mm-hm", "ừ", "dạ") constantly derail memorial stories; thinking cues self-interrupt on laptop speakers. |
| **Heard-State Truncation** | Automatically trims assistant context to played audio timestamp on barge-in | Tracks spoken frames in `LLMContextAggregatorPair` | `conversation.item.truncate` with exact `audio_end_ms` | Parallel stream knows exact heard tokens | Retell / ElevenLabs Agents track spoken character/audio offsets | **Line-level truncation implemented (`T4`):** `heard.ts:30-53` computes `lastFullLineIndex` & `cutLineIndex` (captures `playedMs` at `talk-room.tsx:304` but drops `playedMs` & `segment` before sending to server at `talk-room.tsx:511`!). | **LOW–MEDIUM.** Good foundation; extending `HeardReport` to include `segment` / spoken proportion makes resume/continuation ("go on") much smoother. |
| **Echo Cancellation (AEC) & Mic Capture** | WebRTC `RTCPeerConnection` with native libwebrtc AEC3; optional noise suppression separation | WebRTC Daily/LiveKit transport with hardware/AEC3 | WebRTC native AEC3; warns against raw WS without AEC | WebRTC / browser AEC | WebRTC edge transport | `use-hands-free.ts:272-274`: `getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })`. Hold-to-talk (`talk-room.tsx:659`) uses bare `{ audio: true }`. Playback uses `<audio>` (`talk-room.tsx:406`). Note: `noiseSuppression: true` clips soft Vietnamese final consonants (`T8`). | **MEDIUM.** Chrome-wide AEC3 now covers `AudioContext` on desktop macOS/Windows/Linux, and Safari has system AEC, making `AudioWorklet` safe — but `noiseSuppression` A/B (`T8`) and mobile Safari/Android AEC verification are needed. |
| **Server Turn Orchestration & Streaming** | Streaming LLM tokens → sentence aggregator → streaming TTS concurrently | Frame-based async pipeline; token-by-token into TTS | Single-hop audio-to-audio streaming | Unmute streams LLM tokens directly into Kyutai TTS 1.6B (~350 ms) | Retell / Deepgram stream first clause directly to TTS | **Monolithic whole-turn SSE (`turns/route.ts:49-51`):** emits `accepted`, `processing`, then blocks until `runTurn` completes ALL stages, commits DB, resolves evidence, checks visibility, and stores speech, then emits ONE `answer` event (`talk.ts:714-778`, `turn.ts:242-681`). **~18 sequential Postgres/Neon round-trips** before audio fetch even begins! | **CRITICAL (+600–1,400 ms database & waterfall tax).** Even before the planner runs, ~1.5 s elapses in US `iad1` (`mission-v5.md:184, 193`). |
| **TTS Streaming & TTFA** | Streaming WS TTS (Cartesia sub-90 ms, ElevenLabs Flash ~75–100 ms, Fish WS `pcm`/`mp3`) | `CartesiaTTSService` / `FishAudioTTSService` WebSocket (`chunk_length`, `min_chunk_length`) | Direct audio frames (~200–320 ms) | Kyutai TTS 1.6B text-streaming (~350 ms); Sesame CSM-1B audio-context conditioned | Cartesia Sonic 3.6 WS (**sub-90 ms TTFA**, 44 langs incl. VI, `context_id` continuity); Fish Live WS `wss://api.fish.audio/v1/tts/live` (`format: "pcm"`, `chunk_length`, `min_chunk_length`) | **Whole-clip HTTP WAV per segment (`talk-voice.ts:90-176`, `voice.ts:1500-1556`):** client waits for `cue.settle()` (`talk-room.tsx:567`), then fetches `/audio?segment=0` (`talk-room.tsx:359`) → 4 DB queries → Fish HTTP `/v1/tts` `format: "wav"` (`fish.ts:266-300`, TTFB 283 ms, **TTLB 1,125 ms**) → full-clip BS.1770 normalise → returns WAV blob → `new Audio()`. Parked `T6` (`b57f929`/`9ba65c6`) tried MP3 streaming and stopped over 11 LU variance. | **CRITICAL (+800–1,200 ms TTFA tax).** Whole-clip buffering + `cue.settle()` blocking segment-0 prefetch + HTTP-per-segment connection overhead. |
| **Loudness Normalisation & Dynamics** | LiveKit audio track leveler / WebRTC AGC; voice providers pre-level | Provider level + optional DSP filter frame | Model outputs consistent studio loudness | Model-level studio mastering | Fish API has **`prosody.normalize_loudness`** (separate from text `normalize`!); broadcast streaming uses client/edge EBU R128 momentary AGC + peak limiter | Whole-clip WAV runs BS.1770 `-16 LUFS / -1 dBTP` offline (`loudness.ts:7-8, 270-300`). **BUG in `fish.ts:193-194` & `voice.ts:1529`:** mislabelled top-level `normalize` (text normalisation!) as vendor loudness and never sent `prosody.normalize_loudness`. Streamed MP3 (`9ba65c6`) varied **11 LU** (`-16.2` to `-27.5 LUFS`), causing `T6` to be parked! | **CRITICAL BLOCKER FOR T6.** Solvable deterministically via streaming PCM + causal BS.1770 400 ms-anchor sliding AGC + 5 ms lookahead true-peak limiter (reusing `loudness.ts` DSP math!). |
| **Prosody Continuity & Naturalness** | Single TTS WS session per turn (`context_id` / continuous text push) | Sentence aggregator keeps WS stream warm across sentences | Native single-turn prosody | Sesame CSM conditions on prior 90 s acoustic history; Moshi native | Cartesia `context_id` + `continue: true`; ElevenLabs `previous_text`; Fish Live WS continuous `text` events inside one `start` session | **Isolated per-chunk HTTP calls (`voice.ts:1524-1533`):** each sentence chunk calls `synth.speak()` independently with zero acoustic/text continuity, then `playback-level.ts:74-141` splices WAVs with fixed `300 ms` sentence / `120 ms` clause gaps. Client loads separate `<audio>` blob URLs per segment (`talk-room.tsx:414-458`), adding HTMLMediaElement decode gap jitter. | **HIGH.** Isolated per-sentence HTTP calls reset pitch/energy/pace on every sentence (causing both robotic prosody jumps AND part of the 11 LU variance!). |
| **Thinking Cues / Latency Masking** | Optional filler/backchannel audio via agent state hooks | Idle/thinking audio frames | Natural vocalised hesitation ("Hmm…") | Native acoustic fillers | Retell / Vapi configurable filler clips / ambient noise | `use-thinking-cue.ts:6-150` plays one of 2 server-side keeper-catalogue cues after `700 ms` (`THINKING_CUE_AFTER_MS`), AI-labelled, cached in browser. **TWO BUGS:** (1) `agentSpeaking` ignores cue playback (`talk-room.tsx:162`), causing self-barge-in; (2) `playAnswer` waits for `cue.settle()` BEFORE fetching segment 0 (`talk-room.tsx:567`), wasting up to 2.5 s! | **HIGH.** Excellent invariant-safe concept undermined by two small wiring bugs in `talk-room.tsx`. |

---

## 2. Deep Root-Cause Analysis of Every Friction Point in Posthumous

### 2.1 End-to-End TTFA Anatomy: Where Every Millisecond Actually Goes Today

Using Posthumous's own US-region (`iad1`) measurements (`mission-v5.md:72, 170-185, 193`) and exact code audit, here is the real voice-to-voice critical path for a hands-free spoken question today:

```
User stops speaking (t = 0 ms)
├─ [400 ms]  Endpointer waits CANDIDATE_MS (endpoint.ts:55)
├─ [100–250 ms] Main-thread Smart Turn v3.1 FFT + ONNX WASM (smart-turn.ts:219-300)
│               (OR +1,100 to +2,400 ms if Smart Turn misses / falls back to SILENCE_END_MS=1500 / HESITANT_END_MS=2800!)
├─ [650–1,100 ms] Batch WAV encode + HTTP POST /transcribe + batch Scribe v2 (use-hands-free.ts:136-149)
├─ [350–550 ms] Pre-retrieval DB waterfall in talk.ts:715-732 + turn.ts:251-440:
│               admitTalkTurn → loadSession (2nd) → getTalkGate → viewerContext → subjects.locale
│               → heardForPreviousTurn → acceptTurn → claimTurn → sessions.selectAll (3rd!)
│               → snapshots.select → timed("safety", 0) [150 ms DB ledger write for a 0.1 ms local regex!]
│               → await historyPromise
├─ [560 ms]  timed("query", 1) + timed("embed", 2) in parallel (turn.ts:443-462)
├─ [430 ms]  timed("retrieve", 3) (turn.ts:484-493) + [160 ms] timed("authorize", 4) ledger wrap (turn.ts:516)
├─ [1,400–2,800 ms p50 | 3,700–5,300 ms p95] timed("plan", 5) Gemini 3.5 Flash-Lite / NIM hedge (turn.ts:518)
├─ [500–800 ms] verifyPlan + entailStep (turn.ts:525-566)
├─ [160–800 ms] composeStyle + checkRelevance in parallel (turn.ts:619-628)
├─ [200–350 ms] Post-answer DB waterfall: commitTurn → loadEvidence → visibleUnits → storeSpeech (talk.ts:760-766)
├─ [0–1,800 ms] Client waits for cue.settle() BEFORE calling clipFor(turnId, line0, seg0)! (talk-room.tsx:567)
├─ [150–250 ms] /audio?segment=0 DB waterfall: loadSession → getTalkGate → turns.select → requireAbac + activeFishVoice + audioSecondsToday (talk-voice.ts:92-135)
└─ [1,038–1,125 ms] Fish HTTP whole-clip WAV synthesis + BS.1770 normalise + WAV transfer + <audio> decode (voice.ts:1521-1536, commit b57f929)
================================================================================
TOTAL VOICE-TO-VOICE TTFA TODAY (US iad1): ~6.0–7.5 s p50 | ~10–13 s p95
(Even excluding planner LLM time, non-LLM mechanical overhead alone is ~3.6–4.8 s!)
```

**Why this matters:** You cannot reach **≤ 1.2 s p50 / ≤ 2.0 s p95** by tweaking only one layer. Even with an instant 300 ms LLM, Posthumous's non-LLM mechanical overhead today exceeds **3.5 s**. Conversely, eliminating the mechanical overhead + overlapping retrieval + streaming first-line PCM cuts total TTFA dramatically:
- Removing batch ASR via Scribe v2 Realtime (`R1`): **−650 to −1,000 ms**
- Speculative `embed + retrieve + style` on EoT candidate (`T7`): **−700 to −1,000 ms**
- Collapsing ~18 serial DB round-trips & skipping DB ledger writes for deterministic local steps (`safety`, `query`, `authorize`): **−400 to −650 ms**
- Pre-fetching segment 0 before `cue.settle()` + streaming Fish PCM/WS with 400 ms loudness anchor (`T6` + `R2`): **−750 to −1,100 ms**
- Streaming first verified sentence (`R3` + planner streaming / smaller top-k pack): **−400 to −900 ms**

Combined savings: **−2.9 to −4.6 s**, putting **non-planner overhead down to ~450–650 ms** and total voice-to-voice TTFA squarely into the **1.0–1.5 s p50 / 1.8–2.2 s p95** band (with a clean, non-self-interrupting catalogue cue covering any > 700 ms planner tail).

---

### 2.2 Why T6 Was Parked (Loudness Variance) — And the Hidden Fish API Bug

Inspecting commits `b57f929` and `9ba65c6` alongside `packages/voice/src/providers/fish.ts:193-195` and `packages/services/src/voice.ts:1529` reveals **two distinct root causes**:

1. **API Misconfiguration Bug (`fish.ts:193-194`, `voice.ts:1529`):**
   - `fish.ts:193` states: `/** Vendor loudness. Memorial playback turns this off and sets level itself. */ normalize?: boolean;`.
   - In Fish Audio's actual API specification (`docs.fish.audio`), top-level `normalize` is **context-aware TEXT normalisation** (expanding numbers, dates, currencies, abbreviations into spoken words), **not** audio loudness! Audio loudness normalisation in Fish Audio lives at **`prosody.normalize_loudness`** (default `true`, nested inside the `prosody` object alongside `speed` and `volume`).
   - Because `b57f929` passed top-level `normalize: true` without setting `prosody.normalize_loudness` (and `voice.ts:1529` turned `normalize: false` off on WAV, inadvertently disabling Fish's text normalisation on whole-clip WAV!), testing `normalize` on vs off had zero effect on audio loudness variance!
2. **Fundamental Acoustic Reality of Neural TTS Streaming:**
   - Even with `prosody.normalize_loudness: true`, autoregressive neural TTS models (Fish `s3-pro-free` / `s3-pro`, ElevenLabs, Cartesia) cannot compute true EBU R128 *integrated* loudness before the sentence finishes generating — because integrated loudness requires knowing the entire clip's gated energy. In `9ba65c6`, Fish's streamed MP3 ranged from **−16.2 LUFS to −27.5 LUFS** (11.3 LU spread, median −20.45 LUFS, max true peak −1.6 dBTP). A fixed static gain fails mathematically: boosting by +4.3 dB clips the −1.6 dBTP sentence by +2.7 dBTP, while a +0.6 dB ceiling leaves quiet sentences 10+ LU too soft.

**The Deterministic SOTA Fix — Causal BS.1770 Sliding-Window Loudness Follower + 5 ms Lookahead True-Peak Limiter on Streaming PCM:**
- Switch streaming TTS from Fish MP3 to **Fish raw PCM** (`format: "pcm"`, `sample_rate: 24000`, 16-bit signed LE mono) over HTTP `/v1/tts` or WebSocket `wss://api.fish.audio/v1/tts/live`.
- **Why PCM beats MP3 for streaming loudness:** Zero decode/re-encode overhead, zero MP3 encoder priming delay (~24–48 ms), zero frame-boundary clicks, and we can reuse Posthumous's **exact verified ITU-R BS.1770 K-weighting biquads** (`kWeightShelf`, `kWeightHighPass`) and **4× Catmull-Rom 5 ms lookahead true-peak limiter** (`loudness.ts:29-77, 202-248`)!
- **Exact Streaming Algorithm (Server-Side OR Browser `AudioWorklet`):**
  1. **Opening-Block Anchor (Zero Cold-Start Jump):** Buffer just the first **400 ms of active speech** (1 BS.1770 momentary block = 9,600 samples at 24 kHz = 19.2 KB; skip leading silence < −55 dBFS). Because Fish synthesises at ~3–6× real-time after TTFB (~290 ms), 400 ms of PCM arrives in only **~70–130 ms** after TTFB! Total TTFB-to-first-normalised-byte is **~380–430 ms** (vs **1,125 ms** whole-clip WAV — still saving **~700 ms**!).
  2. **Compute Initial Gain:** Measure K-weighted momentary loudness $L_0$ of that opening 400 ms block, compute $g_0 = \text{clamp}(-16.0 - L_0, -12\text{ dB}, +18\text{ dB})$. Because speech energy within a single sentence typically stays within ±2.5 LU of its first voiced 400 ms, $g_0$ immediately cancels **~80–90% of the 11 LU inter-sentence spread** before sample 0 ever plays!
  3. **Causal Sliding-Window Follower (100 ms hops):** Maintain a ring buffer of K-weighted block energies over the last 3.0 s (EBU R128 Short-Term window), **gated**: ignore any 400 ms block below −45 LUFS (absolute speech gate) or below $\bar{L} - 10\text{ LU}$ (relative gate) so pauses and breaths NEVER pump up background noise. Smoothly slew gain toward $g_{\text{target}} = -16.0 - L_{\text{short-term}}$ at max **±3 dB/s** (inaudible transparent riding).
  4. **5 ms Lookahead True-Peak Limiter (120 samples at 24 kHz):** Apply `limitTruePeaks`-equivalent streaming circular-buffer lookahead limiter with ceiling **−1.05 dBTP** (5 ms attack via minimum-gain deque, 50 ms exponential release). Guarantees **≤ −1.0 dBTP** true peak even on sudden plosives when boosting a −27.5 LUFS sentence by +11.5 dB!
  5. **Provenance Preservation (ADR 0007 / X1):** Emit standard **RIFF/WAVE** stream header with `LIST/INFO` (`ICMT`, `ISFT`) **before** the `data` chunk (with streaming placeholder size `0xFFFFFFFF`, consumed by our own `AudioWorklet` streaming PCM reader which parses the RIFF header, verifies the provenance metadata, and feeds raw Float32 samples into the ring buffer; plus all HTTP `x-ai-*` and `content-credentials` headers!). Once the stream finishes on the server, finalise the RIFF sizes (`finaliseStreamedWav`) and store the finished, exact WAV in the byte cache so replays are instant cache hits!

**Browser `AudioWorklet` + Acoustic Echo Cancellation (AEC) Verification:**
- Historically, Chromium's WebRTC AEC only cancelled `<audio>`/`RTCPeerConnection` playback, breaking echo cancellation for `AudioContext` output.
- **2025–2026 Verified Status:** **Chrome-wide echo cancellation** moved AEC3 into the browser's audio service process on desktop macOS, Windows, and Linux — cancelling `AudioContext` / `AudioWorklet` output natively. Safari on macOS/iOS applies OS-level VoiceProcessingIO / system AEC across Web Audio.
- **Belt-and-braces safety:** For Android Chrome or Firefox edge cases where Web Audio AEC might lag, route `AudioWorkletNode → GainNode (smooth ducking) → MediaStreamAudioDestinationNode` attached to a hidden `<audio>` element (or direct `audioCtx.destination` on desktop Chrome/Safari, gated by browser detection + real-device E2 verification). This gives us **both** Web Audio's sample-accurate `AudioWorklet` playback/ducking/gapless stitching **and** native AEC compatibility!

---

### 2.3 Five Concrete Acoustic, Turn-Taking & UX Bugs in the Current Talk Room

1. **Bug A — Thinking Cue Self-Interruption (`talk-room.tsx:162, 732-736` + `use-thinking-cue.ts:114`):**
   - `talk-room.tsx:162` passes `agentSpeaking: speaking !== null` to `useHandsFree`.
   - `useThinkingCue` plays its own `new Audio()` element (`use-thinking-cue.ts:99`) and NEVER reports an `isPlaying` state back to `TalkRoom`.
   - Consequently, when the cue plays at 700 ms, `agentSpeaking` is **`false`**. The endpointer applies `ONSET_MS = 120 ms` with **no** `BARGE_IN_GRACE_MS` (1 s) and **no** `BARGE_IN_RMS_FLOOR` (−42 dBFS). On laptop speakers, the cue's own acoustic echo triggers `speechStart` in 120 ms → `hands.hearing` becomes `true` → `talk-room.tsx:734` immediately calls `cue.stop()` AND starts recording the cue's own echo as a spurious user turn!
   - **Fix:** Expose `playing: boolean` from `useThinkingCue` and pass `agentSpeaking: speaking !== null || cue.playing` to `useHandsFree`. Only call `cue.stop()` on a *confirmed* `bargeIn` (or `bargeInDuck` after grace), NOT on raw `hands.hearing` during cue playback!

2. **Bug B — `cue.settle()` Blocks Segment-0 TTS Fetch (`talk-room.tsx:567-569`):**
   - When the SSE `answer` arrives, `talk-room.tsx:567` waits for `cue.settle()` (up to `CUE_MAX_WAIT_MS = 2,500 ms`!) **before** calling `playAnswer`, which is where `clipFor(view.turnId, firstLine, 0)` is finally invoked (`talk-room.tsx:415`).
   - **Fix:** Immediately kick off `clipFor(answered.turnId, firstSpeakableIndex, 0)` (or open the streaming audio fetch) *before* awaiting `cue.settle()`. The TTS TTFB/first-segment synthesis then completes **in parallel** while the thinking cue finishes its last syllables, eliminating 500–1,200 ms of dead air between cue and answer!

3. **Bug C — Zero EN/VI Backchannel Recognition (`false-barge-in.ts:15-17` + `talk-room.tsx:163-171`):**
   - Today, `isNonSpeechTranscript(text)` only returns `true` if there are zero letters after stripping `(...)` and `[...]`.
   - If a listener says *"mm-hm"*, *"uh-huh"*, *"yeah, right"*, *"okay"*, *"ừ"*, *"ừm"*, *"dạ"*, *"vâng"*, *"à thế à"* for ≥ 500 ms while the memorial is telling a story, `endpoint.ts` fires `bargeIn` → pauses playback → transcribes `"yeah"` → `isNonSpeechTranscript("yeah")` is `false` → `confirmBargeIn()` **permanently kills the memorial's story** and submits `"yeah"` as a brand-new question to the RAG planner!
   - **Fix (LiveKit `min_interruption_words` + Bilingual Backchannel Classifier):** Add `isBackchannelTranscript(text, locale)` alongside `isNonSpeechTranscript(text)`. When `held.current !== null`:
     - If the transcript is a pure EN/VI backchannel lexicon match (e.g., EN: `yeah`, `yes`, `yep`, `uh-huh`, `mm-hm`, `mhm`, `hmm`, `right`, `okay`, `ok`, `sure`, `i see`, `oh`, `wow`, `really`, `got it`; VI: `ừ`, `ừm`, `ờ`, `dạ`, `vâng`, `à`, `ồ`, `đúng rồi`, `vậy à`, `thế à`, `hay quá`, `trời ơi`) AND ≤ 2 words (or 3 short syllables in VI) AND has no question mark / imperative stop word (`stop`, `wait`, `hold on`, `no`, `dừng`, `khoan`, `đợi`, `không`) → treat as a **backchannel**, call **`resumeVoice()`**, and discard the backchannel transcript so it never pollutes the next turn (avoiding the stale-transcript bug documented in LiveKit Agents!).
     - Even better: with Scribe v2 Realtime (`R1`), partial transcripts arrive in ~150 ms, letting us confirm or resume a held barge-in in **~300–500 ms** instead of waiting up to `HOLD_MAX_MS = 6,000 ms`!

4. **Bug D — Hard-Step Ducking Click & Stale `agentSpeaking` While Held (`talk-room.tsx:261-263, 300-318`):**
   - `audioPlayer.current.volume = ducked ? 0.25 : 1` is an instantaneous gain discontinuity, causing an audible click/zipper artefact. With Web Audio `GainNode.setTargetAtTime(0.22, now, 0.025)`, ducking glides down in ~75 ms and restores smoothly in ~120 ms — sounding like a polite human leaning back to listen.
   - In `bargeIn()` (`talk-room.tsx:310`), `audio.pause()` pauses playback while `speaking` state remains non-null for up to 6 s (`HOLD_MAX_MS`), leaving `agentSpeaking = true` while the room is actually silent! If the user pauses and restarts speaking during `held`, `BARGE_IN_GRACE_MS` and `BARGE_IN_RMS_FLOOR` wrongly suppress their real question.
   - **Fix:** Track `pausedForHold` state and pass `agentSpeaking: (speaking !== null && !pausedForHold) || cue.playing` to `useHandsFree`.

5. **Bug E — Main-Thread Smart Turn v3.1 Bottleneck (`smart-turn.ts:40, 155-260, 289-301`):**
   - `smart-turn.ts:40` still pins `smart-turn-v3.1-cpu.onnx`. Upgrading to **`smart-turn-v3.2-cpu.onnx`** is a zero-schema drop-in that fixes a training padding bug and reduces short-utterance misclassifications ("yes", "okay", "ừ", "dạ") by **~40%**, plus improves ambient noise robustness.
   - `smart-turn.ts:175-176, 205-207` allocates `new Float64Array(p)` inside every recursive call of `fftInto` across 800 frames (~50,000+ heap allocations per pause) **on the UI main thread**, followed by single-threaded ONNX WASM inference on the main thread! On mid-range laptops and mobile Safari, this freezes the main thread for 80–250 ms right at `CANDIDATE_MS`, dropping VAD frames and delaying Scribe WS packets.
   - **Fix:** Move `logMelFeatures` (with pre-allocated iterative radix-2/mixed-radix scratch arrays) + `onnxruntime-web` `InferenceSession` into a **dedicated Web Worker**, transferring the `Float32Array` buffer via transferable `ArrayBuffer`.

---

### 2.4 Database Waterfall & Monolithic Turn Pipeline (`talk.ts`, `turn.ts`, `talk-voice.ts`)

1. **Duplicate & Over-Serialised Queries:**
   - `turns/route.ts:31` calls `admitTalkTurn` (reads `sessions` + counts `turns`). Then `talk.ts:715-732` sequentially calls `loadSession` (reads `sessions` again), `getTalkGate` (reads `subjects`, `memberships`, `grants`, `snapshots`), `viewerContext` (reads `relationships`, `grants` again), `subjects.locale`, and `heardForPreviousTurn` — **6 sequential transactions before `runTurn` starts!**
   - Inside `turn.ts:319-341`, it reads `sessions` a **third** time, `snapshots` a **second** time, and wraps local synchronous `classify(input.text)` (`safety.ts`) in `runStep` (`timed("safety", 0)`) — burning **150 ms in US `iad1`** and **4,000 ms from Australia** (`mission-v5.md:75, 184`) just to persist a 0.1 ms deterministic regex to the ledger!
   - Similarly, `timed("query", 1)` and `timed("authorize", 4, "style_profile")` (`turn.ts:443, 516`) execute extra DB ledger round-trips for deterministic/read-only steps.
   - **Invariant-safe fix:** Consolidate `admitTalkTurn` + session/gate/viewer/subject/heard/history/snapshot/style reads into **ONE single `withActor` read transaction** (`loadTurnContext`), and only persist non-deterministic model steps (`plan`, `repair`, `entail`, `style`) to `turn_steps` (recording deterministic `safety`/`query` timings in memory and committing them in `turns.stage_timings` at `commitTurn`). Zero weakening of RLS, ABAC, `policy_epoch`, or replay determinism!

2. **First-Verified-Line SSE Release (`R3` / `C1`):**
   - Look at `turn.ts:518-676`: today `planAnswer` returns 1–2 propositions, then `verifyPlan` + `entailStep` + `groundFacts` + `composeStyle` + `checkRelevance` + `commitTurn` + `loadEvidence` + `visibleUnits` + `storeSpeech` ALL complete before `turns/route.ts:50` sends a single `answer` SSE event.
   - **How to stream Line 0 safely WITHOUT breaking Invariant 4 (every claim cited) or ADR 0007 (stored speech plan required before TTS):**
     - **Step 1 (Overlap `loadEvidence` + `visibleUnits` with `composeStyle`/`checkRelevance`):** Once `groundFacts` (`turn.ts:569`) selects the verified propositions, their exact `evidence` refs are already final! Resolve `loadEvidence` and `visibleUnits` **in parallel** with `composeStyle` and `checkRelevance` (saving 150–250 ms completely for free).
     - **Step 2 (Pre-warm Fish TTS on Verified Line 0 Before `answer` Commit Completes — OR Stream Line 0 `line` SSE Event):**
       - When `plan` has 2 propositions, **split `composeStyle` and `checkRelevance` per proposition (or prioritise Line 0 first)**: as soon as Line 0 passes `verifyPlan + entail + groundFacts + relevance(line0) + style(line0)`, write a `PARTIAL_SPEECH` row (or commit Line 0 into `turns.speech` with `line_index = 0` bound to `turnId`), emit SSE `event: line` (`{ turnId, index: 0, line }`), and let the client immediately fetch `/audio` for Line 0 **while Line 1 finishes styling/relevance and the final `answer` envelope seals and commits**!
       - **Even simpler, zero-risk Phase 1 win:** Keep the single sealed commit, run `loadEvidence` + `visibleUnits` in parallel with `composeStyle` + `checkRelevance`, combine `commitTurn` + `storeSpeech` into **one DB transaction** (eliminating `talk.ts:766` extra round-trip!), AND return a short-lived signed **audio-prefetch token** (or immediately trigger `/audio?segment=0` inside the same server-side warm-up cache or parallel client fetch) — saving **350–500 ms** with zero envelope schema risk!

3. **Warm, Natural Prosody Without Breaking Grounding (`S2` + Fish WS `R2` + Cartesia VI Evaluation):**
   - **Why Posthumous sounds stitchy across sentences today:** `voice.ts:1524-1533` calls `synth.speak()` in a **sequential `for` loop** over each chunk via separate stateless HTTP requests, resetting the neural vocoder's prosodic state on every sentence and multiplying network/model cold latency!
   - **Fix (`R2` — Fish Live WebSocket `wss://api.fish.audio/v1/tts/live`):** Open ONE Fish Live WebSocket session per committed line (or per turn's speakable lines), send the `start` event with `{ format: "pcm", sample_rate: 24000, latency: fishLatencyFor(model), chunk_length: 100, min_chunk_length: 50, normalize: true, prosody: { speed: 1.0, volume: 0.0, normalize_loudness: true }, reference_id }`, stream verified sentence chunks via `text` events with natural punctuation, and send `flush`/`stop`. This preserves **intra-turn prosody continuity** inside Fish's acoustic state AND eliminates per-chunk HTTP handshake + serial synthesis wait!
   - **Vietnamese Streaming TTS Reality Check:** As noted in `Natural voice conversation agents.md:43`, Fish `s3-pro-free` supports Vietnamese + cloning + Live WS PCM streaming (with `latency: "balanced"`), while paid `s3-pro` adds `latency: "low"`. **Cartesia Sonic 3.6** (`44` languages incl. `vi`, voice cloning, **sub-90 ms TTFA** over WebSockets with `context_id` prosody continuity) is the strongest commercial backup if Fish's free tier ends or fails the Vietnamese zero-tone-error gate (`V4`). Both use identical WebSocket PCM streaming contracts, so building our streaming PCM normaliser + `AudioWorklet` player is **100% provider-agnostic**!

---

## 3. Top 8 Concrete, Ranked, Immediately Buildable Engineering PRs

Ranked by **impact on human-indistinguishable feel + TTFA reduction per unit of engineering effort**, with strict verification against all Posthumous invariants.

---

### PR #1: Instant UX & Acoustic Hygiene — Fix Thinking-Cue Self-Interruption, Segment-0 Prefetch Overlap, Smooth Ducking & EN/VI Backchannel Recovery
**Priority:** P0 (Immediate — highest feel-per-LOC improvement, zero backend risk)  
**Estimated TTFA & UX gain:** Eliminates cue self-interruption bug; saves **500–1,200 ms** when cue plays; cuts false barge-in story kills by **> 80%** on verbal nods.

- **Exact files to touch:**
  - `apps/web/src/components/talk/use-thinking-cue.ts`
  - `apps/web/src/components/talk/talk-room.tsx`
  - `apps/web/src/lib/talk/false-barge-in.ts`
  - `apps/web/src/lib/talk/endpoint.ts`
  - `apps/web/test/unit/false-barge-in.test.ts` (new/extend) & `apps/web/test/unit/endpoint.test.ts`
- **Exact algorithm & design:**
  1. **Cue Playback State:** Expose `playing: boolean` (reactive state or ref + callback) from `useThinkingCue` (true from `element.play()` resolve until `ended`/`error`/`stop()`). In `talk-room.tsx:162`, pass `agentSpeaking: (speaking !== null && !pausedForHold) || cue.playing` to `useHandsFree`. Remove raw `if (hearing) cue.stop()` (`talk-room.tsx:734`); instead stop the cue inside `onBargeIn` and duck it inside `onBargeInDuck`.
  2. **Overlap Segment-0 Fetch with `cue.settle()`:** In `talk-room.tsx:566-569`, immediately locate the first `line.voice === "SPEAK"` index and call `void clipFor(answered.turnId, firstIndex, 0)` **before** `await cue.settle()`.
  3. **Bilingual Backchannel Classifier (`false-barge-in.ts`):** Add `isBackchannelOrNonSpeech(text: string, locale: "en" | "vi"): boolean`. Normalise NFC, lowercase, strip punctuation and bracketed events. Return `true` if empty/non-letter OR if every whitespace token is in the closed EN/VI backchannel set (`yeah`, `yes`, `yep`, `yup`, `uh-huh`, `uh`, `uhm`, `um`, `mm`, `mmm`, `mm-hm`, `mm-hmm`, `mhm`, `hmm`, `hm`, `right`, `okay`, `ok`, `sure`, `oh`, `ah`, `wow`, `really`, `true`, `nice`, `cool`, `i`, `see`, `got`, `it` with ≤ 2 words; VI: `ừ`, `ừm`, `ừh`, `ờ`, `dạ`, `vâng`, `ạ`, `à`, `ồ`, `ôi`, `đúng`, `rồi`, `vậy`, `thế`, `hay`, `quá` with ≤ 3 syllables) AND contains **zero** stop/question tokens (`stop`, `wait`, `hold`, `no`, `what`, `why`, `who`, `when`, `where`, `how`, `dừng`, `khoan`, `đợi`, `không`, `sao`, `gì`, `ai`, `đâu`, `?`). When `held.current` is active and this returns `true`, call `resumeVoice()` and discard the transcript completely.
  4. **Smooth Volume Ramp for Ducking:** Replace hard `audioPlayer.current.volume = 0.25` (`talk-room.tsx:262`) with a 60 ms `requestAnimationFrame` ramp (or Web Audio `GainNode.setTargetAtTime` once PR #2 lands).
  5. **Fix `agentSpeaking` while `held.current` is active:** Add `pausedForHold` state set to `true` in `bargeIn()` (`talk-room.tsx:310`) and `false` in `resumeVoice()` / `confirmBargeIn()` / `stopVoice()`.
- **Invariant safety proof:**
  - Invariant 4 & 6: Thinking cues remain strictly server-side keeper catalogue lines (`GET /cue`), AI-labelled, quota-counted. No synthetic speech words are altered or invented.
  - Invariant 7: Backchannel matching runs purely in browser memory; zero transcripts logged or sent to telemetry.
- **Measurable acceptance test:**
  - Unit tests: 20 EN + 20 VI backchannels resume playback (`resumeVoice` called, `ask` NOT called); 10 EN + 10 VI real interruptions (`"wait"`, `"dừng lại"`, `"what year was that?"`) confirm barge-in and call `ask`.
  - Browser verification (laptop speakers, no headphones): trigger a > 700 ms turn so the cue plays; verify cue plays cleanly to completion without self-triggering `speechStart` or an unintended `/transcribe` call; verify segment-0 HTTP request starts *before* cue `ended` event.

---

### PR #2: Unblock T6 — Streaming Raw PCM + Causal BS.1770 400 ms-Anchor Loudness Follower + 5 ms Lookahead True-Peak Limiter + Browser `AudioWorklet` Player
**Priority:** P0 (Directly solves the 11 LU variance that parked T6; saves **~700 ms** on every single spoken turn)  
**Estimated TTFA gain:** **−650 to −800 ms** on first audio (from ~1,125 ms whole-clip WAV down to ~380–430 ms streaming PCM), with deterministic **−16 ± 1.5 LUFS** parity and **≤ −1.0 dBTP** true peak!

- **Exact files to touch:**
  - `packages/voice/src/providers/fish.ts` (fix `normalize` vs `prosody.normalize_loudness`; add `fishTtsPcmStream` returning `format: "pcm"`, `sample_rate: 24000`, `prosody: { speed, volume, normalize_loudness: true }`)
  - `packages/voice/src/loudness-stream.ts` (new pure DSP module reusing `kWeightShelf`, `kWeightHighPass`, and Catmull-Rom 4× true-peak limiter from `packages/voice/src/loudness.ts`)
  - `packages/voice/src/provenance.ts` (add `wavStreamHeaderWithAiProvenance(sampleRate, input)` writing RIFF + `fmt ` + `LIST/INFO` + `data` with streaming length `0xFFFFFFFF`)
  - `packages/services/src/voice.ts` & `packages/services/src/talk-voice.ts` (add `streamTalkLinePcm` with background write-through WAV finalisation to object cache on stream completion)
  - `apps/web/src/app/api/v1/talk/[sessionId]/turns/[turnId]/lines/[lineIndex]/audio/route.ts` (support `?stream=pcm`, returning `audio/wav` streaming response with `x-ai-*` headers + embedded `LIST/INFO` before `data`)
  - `apps/web/public/audio/pcm-stream-worklet.js` & `apps/web/src/lib/talk/stream-player.ts` (zero-GC `AudioWorkletProcessor` ring buffer + `GainNode` 60 ms smooth ducking + 15 ms anti-click fade-out on barge-in + sample-accurate `playedMs` counter; automatic fallback to blob `<audio>` if `AudioWorklet` unavailable)
  - `apps/web/src/components/talk/talk-room.tsx` (wire `StreamPlayer` into `playAnswer`, `setDucked`, `bargeIn`, `resumeVoice`, `stopVoice`)
- **Exact algorithm & design:**
  1. **Fix Fish API payload:** Keep `normalize: true` (text normalisation for numbers/dates) and explicitly pass `prosody: { speed, volume: 0, normalize_loudness: true }`. Request `format: "pcm"`, `sample_rate: 24000`, `latency: fishLatencyFor(model)`, `chunk_length: 100`.
  2. **Server-side `StreamingLoudnessNormaliser` (`loudness-stream.ts`):**
     - Pre-allocate K-weighting biquad state (`shelf`, `hp`), 400 ms opening anchor buffer (9,600 samples), 30-block (3.0 s) short-term energy ring buffer, and 5 ms lookahead circular buffer (120 samples).
     - On incoming PCM chunks: skip leading silence (< −55 dBFS) until 400 ms of active audio accumulates (~70–130 ms wall time from Fish). Compute $L_0 = -0.691 + 10\log_{10}(\overline{y^2})$ and set initial gain $g = \text{clamp}(-16.0 - L_0, -12, +18)\text{ dB}$. Emit RIFF/WAVE header with `LIST/INFO` provenance + first normalised 400 ms immediately.
     - For every subsequent 100 ms hop (2,400 samples): update K-weighted short-term energy (ignoring blocks < −45 LUFS or < $\bar{L} - 10$ LU), compute target gain, slew `gainDb` toward target at max `0.3 dB / 100 ms` (`3 dB/s`).
     - Run streaming 5 ms lookahead true-peak limiter (ceiling −1.05 dBTP, 50 ms release) before writing Int16 LE samples to the HTTP `ReadableStream`.
     - Tee output bytes into an array; on clean EOF, patch RIFF/`data` sizes (`finaliseStreamedWav`) and store in object cache so repeat plays are instant.
  3. **Client `StreamPlayer` (`AudioWorklet`):**
     - Parses RIFF header on first chunk (asserts `LIST/INFO` presence and `sampleRate`), pushes Int16→Float32 samples into a pre-allocated ring buffer in `AudioWorkletProcessor`.
     - Routes `workletNode → duckGainNode → audioCtx.destination` (or `MediaStreamAudioDestinationNode → <audio>` fallback on Android Chrome/Firefox to guarantee AEC reference).
     - Tracks exact `samplesPlayed / sampleRate * 1000` for `heardAtBargeIn`, and fades `duckGainNode` to 0 over 15 ms on barge-in stop (zero click!).
- **Invariant safety proof:**
  - Invariant 1: Access/ABAC/quota checked via `withActor` before streaming starts (exact same gates as `speakTalkLine`).
  - Invariant 6 & ADR 0007 / X1: Words come strictly from stored `turns.speech` (never from request); every streamed response carries BOTH HTTP `x-ai-*` + `content-credentials` headers AND in-container WAV `LIST/INFO` provenance before byte 0 of audio; visible AI label stays rendered throughout `speaking`.
  - Invariant 7: Zero audio bytes or transcripts in logs/Mongo/Redis.
- **Measurable acceptance test:**
  - Run `scripts/voice-bench/fish-first-audio.mjs` (extended for `?stream=pcm`) on the same 8 EN + VI sentences from `9ba65c6` (free tier `s3-pro-free`, operator-confirmed):
    - Streamed TTFB-to-first-normalised-audio **≤ 450 ms p50** (saving ≥ 600 ms vs whole-clip WAV 1,125 ms).
    - Measured output integrated loudness via `ffmpeg ebur128` across all 8 sentences: **median within ±1.0 LU of −16.0 LUFS**, max sentence-to-sentence spread **≤ 2.5 LU** (down from 11.3 LU!), and **max true peak ≤ −1.0 dBTP**.
  - Unit test `loudness-stream.test.ts` feeds synthetic sine/speech signals ranging from −30 LUFS to −8 LUFS and verifies output stays within `[−17.5, −14.5] LUFS` and `≤ −1.0 dBTP` with zero NaN/clipping.

---

### PR #3: Streaming ASR with ElevenLabs Scribe v2 Realtime WebSocket (`R1`)
**Priority:** P0 (Removes **650–1,000 ms** batch ASR tax from the critical path AND unlocks live partials, instant false-barge-in verification, and speculative retrieval `T7`)

- **Exact files to touch:**
  - `apps/web/src/app/api/v1/talk/[sessionId]/transcribe/token/route.ts` (new POST route issuing a single-use Scribe realtime token via already-implemented `scribeRealtimeToken` in `packages/voice/src/providers/elevenlabs.ts:86-102`)
  - `packages/services/src/talk.ts` (add `issueTalkTranscribeToken(actor, sessionId)` with `withActor` session/gate check + usage metering + rate limit)
  - `apps/web/src/lib/talk/scribe-stream.ts` (new browser WebSocket client for `wss://api.elevenlabs.io/v1/speech-to-text/realtime?model_id=scribe_v2_realtime&token=...`, sending 100 ms 16 kHz Int16 PCM `input_audio_chunk` frames, using **manual commit** driven by our `Endpointer` + Smart Turn verdict so Scribe never prematurely commits on a grieving pause!)
  - `apps/web/src/components/talk/use-hands-free.ts` (stream 16 kHz frames into `scribe-stream.ts` during `speaking` / `trailing-silence`, surface `partialTranscript` to UI, send `{ commit: true }` on `turnEnded`, fall back transparently to batch `/transcribe` if WS drops or token fails)
  - `apps/web/src/components/talk/talk-room.tsx` (render subtle live `partialTranscript` while listening; feed live partials into `held` barge-in verification so non-speech/backchannel resumes in **< 400 ms** instead of waiting up to 6 s!)
- **Exact algorithm & design:**
  1. **Why Manual Commit Driven by Our Endpointer (Not Scribe Auto-VAD):** Grieving listeners pause mid-thought for 1–3 s. If Scribe auto-commits on fixed VAD silence, half-finished sentences get chopped up. Instead, stream 100 ms Int16 PCM chunks (converted from Silero VAD's existing 16 kHz `Float32Array` frames!) from `speechStart` (including the 300 ms pre-roll!) continuously to Scribe v2 Realtime with `commit_strategy: "manual"` and `language_code: locale`.
  2. When `Endpointer` emits `turnEnded` (via Smart Turn v3.2 complete verdict or fallback silence), send `{ message_type: "input_audio_chunk", audio_base_64: "", commit: true }`. Because Scribe has already processed 95% of the audio incrementally, `committed_transcript` returns in **~120–180 ms** (down from 650–1,100 ms batch upload + decode + inference!).
  3. **Fast Barge-In Verification:** While `held.current !== null`, read Scribe's `partial_transcript` events (~150 ms latency). As soon as ≥ 2 non-backchannel words (or an explicit stop word) appear, call `confirmBargeIn()` immediately; if silence returns with only non-speech or a single backchannel word, call `resumeVoice()` within **~400–600 ms** instead of 6 s!
  4. **Zero-Leak Token Lifecycle:** Token TTL = 300 s (`max_session_duration_seconds=300`), refreshed silently in the background before expiry; closed on `pagehide` / unmount / hands-free off.
- **Invariant safety proof:**
  - Invariant 1: Token issuance runs under `withActor` verifying active session, open talk gate, and viewer rate limit.
  - Invariant 7: ElevenLabs API key NEVER reaches the browser (single-use scoped token only); zero transcripts logged in console, Mongo, or Redis; Scribe WebSocket is direct browser→ElevenLabs (same vendor already approved for batch `scribe_v2` in `elevenlabs.ts:42`).
  - Invariant 8: Unit tests use an explicitly named `MockScribeSocket`; production code rejects mocks.
- **Measurable acceptance test:**
  - `window.__talkLatency` (`T9`) measures `speechEnd → transcribed`: **≤ 250 ms p50 / ≤ 400 ms p95** (down from ~850 ms batch).
  - WER parity test on recorded EN + VI probe set: streaming `scribe_v2_realtime` WER within **±1.5% absolute** of batch `scribe_v2`.
  - Fallback test: simulate WS 1006 disconnect mid-turn → automatically falls back to existing WAV batch `/transcribe` without losing the utterance.

---

### PR #4: Collapse the 18-Query Server Waterfall & Overlap Evidence Resolution (`talk.ts` + `turn.ts` + `talk-voice.ts`)
**Priority:** P1 (Pure deterministic latency win: **−400 to −650 ms** on every single turn, zero model quality trade-off)

- **Exact files to touch:**
  - `packages/services/src/talk.ts` (consolidate `admitTalkTurn` + `loadSession` + `getTalkGate` + `viewerContext` + `subjects.locale` + `heardForPreviousTurn` into one `withActor` read transaction `loadTurnBootstrap`; pass pre-loaded session/snapshot/history/style into `runTurn`; overlap `loadEvidence` + `visibleUnits` with `composeStyle` + `checkRelevance`; merge `storeSpeech` into `commitTurn`)
  - `packages/answer/src/turn.ts` (accept optional pre-loaded `bootstrap` context; stop calling `runStep` DB ledger writes for local deterministic `safety` (`stepIdx: 0`), `query` (`stepIdx: 1`), and `authorize` (`stepIdx: 4`) — record their timings in `stageTimings` only, keeping `runStep` strictly for non-deterministic external/LLM calls: `embed`, `retrieve`, `plan`, `repair`, `entail`, `style`)
  - `packages/services/src/talk-voice.ts` (combine `loadSession`, `getTalkGate`, `turns.select`, `requireAbac`, `activeFishVoice`, `audioSecondsToday` from 4 separate `withActor` transactions into **one** `withActor` read transaction before Fish synthesis!)
- **Exact algorithm & design:**
  1. In `turns/route.ts`, call `bootstrapTalkTurn(actor, sessionId, parsed.data)` which opens **1** `withActor` transaction to check rate limit, verify open gate + policy epoch, load session + snapshot + viewer relation/scope + subject locale + prior `HISTORY_TURNS` + approved `StyleProfile` + previous turn `heard` validation. That replaces **10 sequential DB round-trips** with **1**!
  2. In `turn.ts:341`, run `classify(input.text)` synchronously in memory (~0.1 ms, zero DB write!). Same for `extractQuery` (only hit DB if `relativeRequest(input.text)` needs `resolveAnchorDate`). Keep `stageTimings.safety` and `stageTimings.query` populated so `T9` observability is preserved.
  3. In `turn.ts:617-628`, start `loadEvidence` + `visibleUnits` (via injected callback) in parallel with `composeStyle` and `checkRelevance`, since `verified.propositions` evidence refs are already immutable after `groundFacts` (`turn.ts:569`).
  4. Persist `speech` column inside `commitTurn` (`turns` update) instead of a separate `storeSpeech` transaction (`talk.ts:766`).
  5. In `talk-voice.ts:92-135`, fold all 4 pre-synthesis DB checks into a single `withActor` transaction (reducing `/audio` DB overhead from ~160 ms to ~35 ms).
- **Invariant safety proof:**
  - Invariant 1: Every query stays strictly inside `withActor` (RLS enforced); zero `withOwner`.
  - Invariant 2: Zero schema changes.
  - Invariant 3 & 4: `policy_epoch`, ABAC (`requireAbac`), gate state, `visibleUnits`, and `speech` persistence remain checked on every turn and audio request — in fact, consolidating checks into a single transaction makes them **more** atomic (stronger snapshot consistency!).
  - Replay safety: Idempotent local steps (`classify`, `extractQuery`) are pure functions of `input.text`, so skipping their `turn_steps` rows never alters replay determinism.
- **Measurable acceptance test:**
  - Run `pnpm --filter @posthumous/evaluation latency` on US sandbox (`iad1`): verify pre-planner elapsed time (`safety + query + authorize + embed + retrieve`) drops from **~1.50 s** (`mission-v5.md:193`) to **≤ 0.85 s p50**, and `safety` drops from **150 ms** to **≤ 2 ms**; `/audio` pre-TTS DB time drops **≥ 100 ms**.
  - All existing integration tests (`pnpm test:integration`) and turn-replay/cancellation tests pass identically.

---

### PR #5: Smart Turn v3.2 Upgrade + Dedicated Web Worker FFT/ONNX + `noiseSuppression` A/B (`T5` + `T8`)
**Priority:** P1 (Fixes short-utterance false cutoffs by ~40%, eliminates main-thread audio/UI jank, improves Vietnamese ASR tone/consonant fidelity)

- **Exact files to touch:**
  - `scripts/fetch-smart-turn.mjs` (update pinned model & sha256 to `smart-turn-v3.2-cpu.onnx` from `pipecat-ai/smart-turn-v3`)
  - `apps/web/src/lib/talk/smart-turn.ts` (replace recursive `fftInto` per-call `new Float64Array` allocations with pre-allocated iterative FFT scratch buffers; export pure feature extractor + worker proxy)
  - `apps/web/src/lib/talk/smart-turn.worker.ts` (new Web Worker hosting `onnxruntime-web` WASM session + `logMelFeatures`, receiving zero-copy transferred `Float32Array` slices)
  - `apps/web/src/lib/talk/endpoint.ts` (lower `CANDIDATE_MS` from `400 ms` to `300 ms` once v3.2 is in a Worker; add `ONSET_RMS_FLOOR` energy gate for `T8` so quiet background clicks never open a turn)
  - `apps/web/src/components/talk/use-hands-free.ts` (support configurable `noiseSuppression` flag for `T8` A/B test; reduce `TAIL_MS` from `400 ms` to `150 ms` when Scribe Realtime is active)
- **Exact algorithm & design:**
  1. **Zero-Allocation Iterative FFT + Worker Offload:** Pre-allocate `re`, `im`, `frame`, `power`, `logMel` buffers once at worker init. On `endCandidate` at `300 ms` silence, transfer a copied 8 s `Float32Array` to `smart-turn.worker.ts` via `postMessage(buf, [buf.buffer])`. Worker runs `logMelFeatures` (~4–6 ms) + `smart-turn-v3.2-cpu.onnx` (~15–35 ms in WASM SIMD) and posts back `{ probability, inferenceMs }` with **0 ms main-thread blocking**.
  2. **Onset Energy Gate (`T8`):** In `endpoint.ts:idleFrame`, require `rms >= ONSET_RMS_FLOOR` (`0.004`, ≈ −48 dBFS) when `!agentSpeaking` (so distant TV/fan hum doesn't trigger false speech starts, while `BARGE_IN_RMS_FLOOR = 0.008` / −42 dBFS stays stricter during agent playback).
  3. **Dual-Track / `noiseSuppression: false` A/B (`T8`):** Browser WebRTC `noiseSuppression: true` uses aggressive spectral gating that suppresses soft Vietnamese final stops (`-p`, `-t`, `-c`, `-ch`) and quiet bereaved voices. Add an A/B toggle (default tested via recorded EN/VI WER harness) comparing `noiseSuppression: false` vs `true` while keeping `echoCancellation: true` and `autoGainControl: true` ALWAYS ON.
- **Invariant safety proof:**
  - Pure client-side DSP/WASM inference; zero audio leaves the browser to any new third party; model file is self-hosted under `/smart-turn/` with pinned SHA-256 (same supply-chain security as v3.1).
- **Measurable acceptance test:**
  - Unit equivalence test: zero-allocation iterative FFT matches direct DFT within `1e-10`; worker inference produces identical probability to synchronous reference.
  - Performance test (Chrome DevTools trace): main-thread long task during `endCandidate` drops from **80–250 ms → < 2 ms**; worker round-trip **≤ 50 ms p95**.
  - Recorded pause set (`E2`): EN & VI false cut-off rate **≤ 3%**; short-utterance ("yes", "okay", "ừ", "dạ") completion accuracy improves over v3.1 baseline.

---

### PR #6: Speculative Retrieval & Style Pre-Warming on Stable Partial / EoT Candidate (`T7`)
**Priority:** P1 (Hides the entire ~850 ms `embed + retrieve + style` stage behind the user's final 300–500 ms!)  
**Estimated TTFA gain:** **−600 to −900 ms** on every hands-free turn with a cache hit!

- **Exact files to touch:**
  - `apps/web/src/app/api/v1/talk/[sessionId]/prefetch/route.ts` (new lightweight POST endpoint `{ text, locale }`)
  - `packages/services/src/talk-prefetch.ts` (new service: runs `withActor` session/gate/policyEpoch check + `extractQuery` + `embedQuery` + `retrieve` + `loadApprovedStyle`; stores result ONLY in an **in-process, short-TTL (8 s), keyed-by-`(sessionId, policyEpoch, sha256(normalisedText))` Weak/LRU memory map** — NEVER in Redis or Mongo!)
  - `packages/services/src/talk.ts` & `packages/answer/src/turn.ts` (accept optional `prefetchedPack` if `(sessionId, policyEpoch, normalisedQuery)` matches and TTL < 8 s, bypassing `embed` + `retrieve`; abort/discard cleanly if user kept speaking and final text diverges)
  - `apps/web/src/components/talk/use-hands-free.ts` (when `endCandidate` fires at 300 ms silence AND Scribe Realtime `partialTranscript` has ≥ 3 words, fire `POST /prefetch` with `AbortController`; abort immediately if user resumes speaking!)
- **Exact algorithm & design:**
  1. **Why NOT Speculative LLM (`planAnswer`) Yet?** Running speculative LLM planning burns Gemini free-tier quota (`mission-v5.md:231` already showed 429 exhaustion under load!) and risks ledger churn. By contrast, speculative `embed + retrieve` is cheap, read-only, takes **~850 ms** on the critical path, and can be safely discarded with zero side effects!
  2. **Strict Privacy & Invariant-7 Compliance:** Because Invariant 7 forbids subject content or user prompts in Redis or Mongo, the speculative cache MUST live strictly in **short-lived, bounded server RAM** (or return an opaque HMAC-signed `prefetchId` bound to `(accountId, sessionId, policyEpoch, textHash)` on warm Vercel Fluid Compute instances; on cold/different instance, gracefully cache-misses with zero error). Even simpler on Vercel serverless where requests can hit different instances: **keep `embed + retrieve` fast via PR #4**, AND when sticky/Fluid Compute hits the same instance (~70–85% hit rate in active talk sessions), reuse the in-memory `Map<string, Promise<PrefetchEntry>>` (TTL 8 s, max 32 entries, cleared on `policy_epoch` mismatch or `cancel`)!
  3. **Match Rule:** Reuse the prefetched `EvidencePack` if `normalise(finalText) === normalise(prefetchedText)` (exact match after trimming/punctuation, ~75%+ hit rate at `endCandidate` 300 ms!) — or if token Jaccard similarity ≥ 0.85 for embedding reuse while re-running fast lexical fusion. Never run `planAnswer` until the committed final transcript arrives.
- **Invariant safety proof:**
  - Invariant 1: Prefetch uses `withActor` (RLS + ABAC + open gate); rejects if `policy_epoch` changed before commit.
  - Invariant 4 & 5: No LLM call runs speculatively; zero claims are generated or displayed before full turn verification.
  - Invariant 7: **Zero** subject content, prompts, transcripts, or embeddings stored in Redis, Mongo, or logs. Strictly ephemeral in-process RAM with 8 s TTL and explicit `.delete()` on consume/cancel.
- **Measurable acceptance test:**
  - Measure on 30 real spoken hands-free turns (Fluid Compute / warm server): report speculative hit rate (target **≥ 65%**) and saved ms on hit turns (target **≥ 500 ms p50**).
  - Security test: bump `policy_epoch` between `/prefetch` and `/turns` → prefetched pack is rejected and full retrieval runs cleanly under the new epoch.

---

### PR #7: Fish Live WebSocket TTS (`R2`) + Continuous Multi-Sentence Prosody Pipeline
**Priority:** P2 (Eliminates per-chunk HTTP overhead, unlocks smooth cross-sentence prosody continuity, and prepares clean adapter seam for Cartesia Sonic 3.6 if needed)  
**Estimated TTFA & prosody gain:** **−100 to −200 ms** on segment 0 + **−300 to −500 ms** on segments 1..N + dramatically smoother cross-sentence pitch/cadence.

- **Exact files to touch:**
  - `packages/voice/src/providers/fish-ws.ts` (new Fish Live WebSocket client for `wss://api.fish.audio/v1/tts/live` using JSON/MessagePack `start` → `text` → `flush` → `stop` events, `format: "pcm"`, `sample_rate: 24000`, `chunk_length: 100`, `min_chunk_length: 50`, `latency: fishLatencyFor(model)`, `normalize: true`, `prosody: { speed: 1.0, volume: 0.0, normalize_loudness: true }`)
  - `packages/voice/src/tts.ts` & `packages/services/src/voice.ts` (add `streamMemorialLineWs` feeding all verified chunks of a line sequentially into ONE warm Fish WS session, piping raw PCM straight through PR #2's `StreamingLoudnessNormaliser`!)
  - `packages/voice/src/sentences.ts` (implement `S2` breath-group chunking: split long verbatim quotes > 22 words at natural clause boundaries into breathable chunks WITHOUT altering a single word!)
- **Exact algorithm & design:**
  1. Instead of `voice.ts:1524-1533` spawning separate stateless HTTP calls per sentence chunk, open **one** Fish WebSocket per committed `SPEAK` line.
  2. Send `start` with voice `reference_id`, `model`, `format: "pcm"`, `sample_rate: 24000`, `chunk_length: 100`, `min_chunk_length: 50`, `prosody.normalize_loudness: true`.
  3. Push each verified `SpeechChunk` via `text` event (preserving exact verified words + punctuation), followed by `flush` after chunk 0 so first audio starts immediately without waiting for later chunks, then `stop` after the final chunk.
  4. Pipe the continuous PCM audio stream through PR #2's `StreamingLoudnessNormaliser` → RIFF/WAVE stream with `LIST/INFO` provenance → client `AudioWorklet` player.
  5. **Spoken-Length Breath Groups (`S2`):** In `sentences.ts`, keep verbatim quote words 100% untouched (preserving Invariant 4), but cap `MAX_CHARS` for first-sentence chunking at ~130 chars at clause boundaries so Fish emits first audio sooner and `ST-7` long spoken sentences pass on Borman.
- **Invariant safety proof:**
  - Invariant 4 & 6: Only verified `turns.speech` text enters the WS `text` events; zero words added/edited; AI provenance headers + WAV `LIST/INFO` preserved; quota deducted on actual streamed duration.
  - Invariant 8: WS client accepts injectable `WebSocket` constructor for unit tests; production rejects mock adapters.
- **Measurable acceptance test:**
  - Benchmark Fish Live WS vs HTTP `/v1/tts` on 8 EN + VI multi-sentence lines (free tier `s3-pro-free`, operator-confirmed): WS first-audio latency **≤ HTTP**, total multi-sentence completion **≥ 25% faster**, zero cross-sentence pitch reset clicks, and loudness within **−16 ± 1.5 LUFS / ≤ −1.0 dBTP**.
  - `ST-7` spoken length check passes on Borman eval suite (`≤ 5%`).

---

### PR #8: First-Verified-Line SSE Streaming (`R3` / `C1`) + Streaming Planner Pack Trim & Latency Telemetry Gate (`T9` + `E1`/`E5`)
**Priority:** P2 (Cuts tail latency on multi-proposition turns and enforces continuous voice-to-voice SLO regression gating)  
**Estimated TTFA gain:** **−400 to −800 ms** on 2-proposition answers and p95 tail turns.

- **Exact files to touch:**
  - `packages/answer/src/turn.ts` & `packages/services/src/talk.ts` & `apps/web/src/app/api/v1/talk/[sessionId]/turns/route.ts`
  - `apps/web/src/components/talk/talk-room.tsx` (handle SSE `event: line` to display & begin streaming Line 0 audio immediately while `answer` finalises Line 1 + suggestions)
  - `packages/evaluation/src/conversation/` (add `E1` recorded-audio cassette runner + `E5` Full-Duplex-Bench-style interruption/backchannel scoring for CI)
- **Exact algorithm & design:**
  1. **Line-0 Fast Path (`R3`):** When `verified.propositions.length >= 2` after `groundFacts`:
     - Fire `checkRelevance(prop[0])` + `composeStyle([prop[0]])` in parallel with `checkRelevance(prop[1..])` + `composeStyle(prop[1..])` AND `loadEvidence` + `visibleUnits`.
     - As soon as `prop[0]` passes relevance + style + evidence visibility: persist Line 0 into `turns.speech` (with `status: 'PARTIAL'` or line-indexed JSONB) and emit SSE `event: line` (`{ turnId, index: 0, line }`).
     - Client immediately renders Line 0 (with its clickable source citation + AI voice label!) and starts streaming `/audio?segment=0` while Line 1 finishes styling/relevance and the final `commitTurn` seals the complete envelope (`event: answer`).
     - **Fail-closed guarantee:** If `prop[0]` fails relevance, nothing is emitted on `event: line`; if `prop[1]` fails relevance, Line 0 is already verified and cited, so the final envelope simply commits `[Line 0]`. Zero unverified or uncited text can EVER reach the screen or speaker!
  2. **Planner Pack Size Audit (`mission-v5.md:172-176`):** Notice from the US probe that trimming the planner pack from ~5,200 tokens to ~3,100 tokens cut Gemini 3.5 Flash-Lite p50 from **1.4 s → 0.7 s** and p90 from **3.7 s → 0.9 s**! Measure a `topK` / excerpt-window trim on Borman & Fictional suites so p95 stays under 1.5 s without losing `recall@10 ≥ 0.90` or `coverage ≥ 0.80`.
  3. **External-Clock E1/E5 Harness (`T9`):** Score end-to-end audio-to-audio latency (last caller speech sample → first agent audio sample > −45 dBFS), false cut-off rate EN/VI, barge-in stop latency, and backchannel resume rate in CI using recorded cassettes (zero live paid calls in CI, numbers + probe IDs only in logs per Invariant 7).
- **Invariant safety proof:**
  - Invariant 4: Line 0 is emitted on SSE ONLY after `verifyPlan + entail + groundFacts + checkRelevance(line0) + visibleUnits(line0)` all pass — 100% cited to viewer-visible approved evidence.
  - Invariant 5: Every model call stays schema-validated through `@posthumous/router` with zero tools.
  - Invariant 6 & ADR 0007: Line 0 audio still reads strictly from server-persisted `turns.speech[0]` after ABAC + quota checks, never from client text.
  - Invariant 7: Evaluation logs store numeric timings and probe IDs only.
- **Measurable acceptance test:**
  - Multi-proposition turns emit `event: line` (index 0) **≥ 350 ms** before `event: answer`; Line 0 audio starts playing before Line 1 completes.
  - Full US-region (`iad1`) voice-to-voice benchmark with PRs #1–#8 enabled meets Mission v5 targets:
    - **TTFA p50 ≤ 1.2 s / p95 ≤ 2.0 s**
    - **EoT false cut-off ≤ 3% EN & VI**
    - **Barge-in stop ≤ 300 ms; backchannel false barge-in ≤ 5%**
    - **Loudness −16 ± 1.5 LUFS, true peak ≤ −1.0 dBTP**
    - **100% citation precision / zero ungrounded spoken words**

---

## 4. Recommended Implementation Sequence & Latency Waterfall Projection

| Rollout Wave | PRs Included | Cumulative TTFA (US `iad1`, p50 / p95) | Key Risk Mitigated |
|---|---|---|---|
| **Baseline Today** | Current `HEAD` | ~6.0 s / ~11.0 s | Batch ASR + 18 DB hops + whole-clip WAV + cue bugs |
| **Wave 1 (Fast Wins, 2–3 days)** | **PR #1** (Cue/Backchannel/Prefetch) + **PR #4** (DB Waterfall Collapse) + **PR #5** (Smart Turn v3.2 + Worker) | ~3.4 s / ~5.5 s | Eliminates cue self-interruption, backchannel kills, UI jank, and ~600 ms DB tax |
| **Wave 2 (Streaming Core, 4–5 days)** | **PR #2** (T6 Streaming PCM + BS.1770 Follower + `AudioWorklet`) + **PR #3** (R1 Scribe v2 Realtime WS) | ~1.8 s / ~3.1 s | Eliminates batch ASR (~900 ms) + whole-clip WAV (~750 ms) + 11 LU variance |
| **Wave 3 (Human Parity, 4–5 days)** | **PR #6** (T7 Speculative Retrieval) + **PR #7** (R2 Fish Live WS + S2 Breath Groups) + **PR #8** (R3 First-Line SSE + Pack Trim + E1/E5) | **≤ 1.2 s / ≤ 2.0 s** | Eliminates retrieval wait on critical path + multi-line tail + cross-sentence prosody reset |

> **Unresolved External Dependency Flag (for Owner):**
> 1. **Gemini Key Pool (`mission-v5.md:180, 231`):** Replacing dead Gemini keys (2 & 5) and ensuring paid/sufficient quota is a prerequisite to eliminating the 5 s planner timeouts — no client streaming trick can hide a 5 s 429-induced fallback to NIM.
> 2. **Vietnamese Cloned Streaming TTS (`Natural voice conversation agents.md:43`):** Run a 10-clip free-tier comparison of Fish `s3-pro-free` Live WS PCM vs **Cartesia Sonic 3.6** WS PCM (`context_id`) on the Vietnamese 6-tone carrier probes (`VI_TONE_CARRIER_PROBES`) once consented Vietnamese recordings (`V3`) arrive, before locking the production paid TTS vendor.
