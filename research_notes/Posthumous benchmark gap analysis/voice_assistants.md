# Full-Duplex Voice Assistant Turn-Taking and Latency Engineering

Scope: public sources only, prefer 2025-2026. Verified = read from the cited page or paper in this session. Snippet = seen only in search result text, not opened. Unverified items are marked. Gaps are listed per question. Research date: 2026-12-07.

## Key Question 1: OpenAI Realtime API (server VAD, semantic VAD, barge-in, truncation, first-audio latency)

### Takeaway
OpenAI exposes two turn detectors: `server_vad` (silence-threshold based, three documented tuning fields) and `semantic_vad` (model-based, with an `eagerness` knob that tunes a maximum wait timeout). The docs do not publish default millisecond values, first-audio latency figures, or interruption/truncation mechanics, so none of those can be quoted as verified.

### Cited Findings
- `server_vad` fields: `threshold` (0 to 1; "a higher threshold will require louder audio to activate the model"), `prefix_padding_ms` (audio kept before detected speech), `silence_duration_ms` (silence needed to end a turn; shorter is faster). No defaults or ranges are stated; 0.5 / 300 / 500 appear only in an example config — [OpenAI Realtime VAD guide](https://developers.openai.com/api/docs/guides/realtime-vad) (verified)
- `semantic_vad` `eagerness`: `auto` (default, equal to `medium`), `low` (user may take their time), `high` (chunks audio as soon as possible). Tunes "the maximum wait timeout"; no timeout values given — [OpenAI Realtime VAD guide](https://developers.openai.com/api/docs/guides/realtime-vad) (verified)
- Events documented: `input_audio_buffer.speech_started`, `input_audio_buffer.speech_stopped`. Example config sets `interrupt_response: true`, which the page says applies only in conversation mode. Page does not describe `response.cancel` or truncation behaviour — [OpenAI Realtime VAD guide](https://developers.openai.com/api/docs/guides/realtime-vad) (verified)
- Setting turn detection to null means the client must trigger responses manually — [OpenAI Realtime VAD guide](https://developers.openai.com/api/docs/guides/realtime-vad) (snippet)
- Developer forum report: with semantic VAD and `eagerness: low`, one user saw about 5 s of silence before a response, and fillers such as "umm" caused unexpected transcription-completion events in transcription mode. Single anecdotal report, unverified — [OpenAI Community: semantic VAD with transcription mode](https://community.openai.com/t/semantic-vad-might-not-be-working-with-transcription-mode/1151522) (snippet)

### Inferences
- Posthumous should treat `eagerness` as a named, testable setting (low/medium/high) and measure its effect on pause-cutoff rate and response gap on its own corpus, rather than assume the default.
- Filler and hesitation handling ("ờ", "ừm" equivalents in Vietnamese) is a known failure mode for semantic endpointers. Add it to the test set.
- Truncation-on-interrupt behaviour must be verified empirically against the live API; it is not documented in the fetched page.

### Gaps
- First-audio latency for OpenAI Realtime: no figure found in the fetched docs. Not quoted.
- Barge-in and transcript truncation mechanics (what is kept in the transcript after cut-off): not in the fetched page. Needs the Realtime server-events reference or a direct test.
- Default values for `server_vad` and semantic timeout ms: not published on the page.

## Key Question 2: Gemini Live API (native audio, affective dialog, proactive audio, interruption, VAD, latency)

### Takeaway
Gemini Live offers affective dialog and proactive audio as opt-in flags in the setup message, and proactive audio causes the model to wait until the user finishes and to ignore background chatter. The automatic VAD parameter reference and interruption-truncation behaviour were not retrieved, and model naming in the docs is inconsistent, so those points need checking against the live reference.

### Cited Findings
- Affective dialog: set `enable_affective_dialog` to `true` in the setup message; the model "attempts to understand and respond based on the tone of voice and emotional expressions". Doc warns: "Affective Dialog can produce unexpected results." Not stated to apply to `gemini-3.8-live` — [Configure Gemini capabilities (Vertex AI)](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/live-api/configure-gemini-capabilities) (verified)
- Proactive audio: set `proactive_audio` to `true` in the `proactivity` field. "Gemini responds after the user is done speaking." Prevents responses to external chatter. Input audio tokens are billed while Gemini listens; output audio tokens only when it responds — [Configure Gemini capabilities (Vertex AI)](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/live-api/configure-gemini-capabilities) (verified)
- Proactive audio is not on by default for `gemini-live-2.5-flash-preview-native-audio-09-2025`; the older preview model had a discontinuation date of 17 Oct 2025 — [Using Proactive Audio (Vertex AI)](https://cloud.google.com/vertex-ai/generative-ai/docs/live-api/proactive-audio) (snippet)
- Automatic VAD can be disabled, with `activityStart` / `activityEnd` sent manually — [Live API capabilities guide](https://ai.google.dev/gemini-api/docs/live-api/capabilities) (snippet)
- Automatic VAD parameters (`startOfSpeechSensitivity`, `endOfSpeechSensitivity`, `prefixPaddingMs`, `silenceDurationMs`) exist per search snippets, but the values and defaults were not retrieved — unverified
- Model naming: the fetched page uses `gemini-3.8-live` in examples and `gemini-live-2.5-flash-native-audio` for the affective and proactive configuration. Not reconciled. Treat both as unverified until checked against the reference.

### Inferences
- Proactive audio's "wait for user done + ignore background chatter" behaviour is the Gemini equivalent of a turn-end gate. It is also the behaviour most likely to conflict with Posthumous's hands-free auto-send design. Test it directly.
- Affective dialog is a candidate for Posthumous's grief-sensitive contexts, but the doc's own "unexpected results" warning means it should be off by default and evaluated before any use.

### Gaps
- Interruption handling in Gemini Live (what happens to output already generated when the user barges in): not found in the fetched page.
- Gemini Live first-audio latency: no current figure found. The Full-Duplex-Bench figure in Q4 is for an older model (`gemini-2.0-flash-live-001`).

## Key Question 3: Sesame CSM, Pi, and open systems (Moshi, Pipecat Smart Turn, LiveKit turn detector, Deepgram Flux)

### Takeaway
Open turn-detection models are now small enough for CPU inference. Pipecat Smart Turn v3.2 (about 8 MB int8, Whisper-Tiny backbone) is the most fully documented. Deepgram Flux publishes explicit threshold and timeout parameters but its latency and accuracy figures are vendor-reported. Moshi models two parallel audio streams, which removes explicit turn segmentation. Sesame's open CSM is a speech generator with no turn logic, and LiveKit and Pi yielded no usable numbers.

### Cited Findings
**Pipecat Smart Turn v3.2** (open, [GitHub README](https://github.com/pipecat-ai/smart-turn)) (verified)
- Whisper-Tiny backbone with a linear classifier, about 8M parameters
- Input: 16 kHz mono PCM; up to 8 s; shorter input left-padded with zeros
- Intended use: run after a VAD (e.g. Silero) detects silence, on the full user turn
- Sizes: 8 MB (int8, CPU), 32 MB (fp32, GPU). GPU is about 1% more accurate
- Latency per README: "as little as 10ms on some CPUs", under 100 ms on most cloud instances; about 65 ms on a standard Pipecat Cloud 1x instance
- 23 languages listed as a feature. Vietnamese appears only in that list. No per-language accuracy published. The decision threshold is not stated in the README
- Vendor blog figure: "CPU inference in just 12ms" ([Daily announcement](https://www.daily.co/blog/announcing-smart-turn-v3-with-cpu-inference-in-just-12ms/)) (snippet)
- Third-party re-export, int8 CPU: mean 37.3 ms, p95 50.6 ms ([Soniqo Smart-Turn-v3.2-ONNX](https://huggingface.co/soniqo/Smart-Turn-v3.2-ONNX)) (snippet, unverified)
- Conflict: the per-decision figures differ by setup (10-12 ms vs 37-65 ms). Reproduce on target hardware using the repo's `benchmark.py`.

**Deepgram Flux** (proprietary, but parameters documented) ([Flux configuration](https://developers.deepgram.com/docs/flux/configuration)) (verified)
- `eot_threshold`: range 0.5-1.0, default 0.7 (Voice Agent API default 0.8). Higher means fewer false positives and slightly more latency
- `eager_eot_threshold`: range 0.3-0.9, unset by default. Enables `EagerEndOfTurn` / `TurnResumed` events. Must be less than or equal to `eot_threshold`
- `eot_timeout_ms`: range 500-60000, default 5000. Forces `EndOfTurn` after silence regardless of confidence. Timer resets on new speech
- Setting `eot_threshold` to 1.0 disables natural end-of-turn detection; `ForceEndTurn` is then required
- Deepgram's evaluation article: 100+ hours of labelled real conversations with timestamped EoT labels; Flux start-of-turn detection "within ~100-200ms of a typical first word duration" with false positive rate "≲ 1-2%"; switching to sequence alignment gave "3-5% absolute increases in precision and recall across models" — [Evaluating end-of-turn detection models](https://deepgram.com/blog/evaluating-end-of-turn-detection-models) (verified). Vendor-authored; per-model figures are in charts not extracted
- Launch-page figures (search snippet): EoT latency 100-500 ms per docs; "p90 (p95) latency of 1 second (1.5 seconds)"; agent latency 200-600 ms lower than pipeline; ~30% fewer false interruptions — [Deepgram Flux launch](https://deepgram.com/learn/introducing-flux-conversational-speech-recognition) (snippet, unverified). Together AI card reports "median EoT latency under 300ms with p95 at 1.5 seconds" (snippet). The p90 and median figures are not comparable

**Moshi (Kyutai)** ([arXiv 2410.00037](https://arxiv.org/abs/2410.00037)) (verified from abstract)
- "Theoretical latency of 160ms, 200ms in practice". Hardware for the 200 ms figure not confirmed in the fetched text
- Models user and system speech as parallel streams, removing explicit turn boundaries; text tokens are generated as a prefix to audio tokens ("Inner Monologue")

**Sesame CSM** ([Sesame research](https://sesame.com/research), [CSM GitHub](https://github.com/SesameAILabs/csm))
- Single-stage model with a small decoder for low-latency generation (snippet)
- Open CSM is an audio-generation model that cannot produce text; the Hugging Face card says the interactive demo uses a fine-tuned variant not released — [CSM-1B on Hugging Face](https://huggingface.co/sesame/CSM-1B) (snippet)
- Secondary summary says CSM does not model turn-taking or natural pauses (unverified secondary source)

**LiveKit turn detector**: the article fetch failed (blog URL returned no usable content). No figures obtained. Gap.

**Pi (Inflection)**: not researched in this session. Gap.

### Inferences
- A two-stage design is supported by the sources: a VAD for silence, then a small turn classifier such as Smart Turn on the completed utterance. This is cheap enough to run locally.
- For Posthumous: start with Flux-style thresholds as test parameters (eot 0.7, eager 0.5, timeout 5000 ms as a backstop; reduce the timeout for a memorial companion if long pauses are not common in the target speaker's pattern). Each must be tuned on a Vietnamese and English test set, not adopted.
- Moshi's latency (160-200 ms) is for a full-duplex speech model, not a cascade. It is not a fair comparison with Posthumous's 1.2 s TTFA target, which covers a grounded retrieval and answer pipeline.

### Gaps
- Turn-detection thresholds used by Sesame, Pi, and LiveKit: not found.
- Smart Turn decision threshold: not in the README; needs `inference.py`.
- Vietnamese or any non-English accuracy for Flux, Smart Turn, or LiveKit: none found.

## Key Question 4: Human timing norms and evaluation protocols (Full-Duplex-Bench, MOS, response gap, interruption success)

### Takeaway
Human turn gaps average about 200 ms, and the cross-language variation is small (about 250 ms). Full-Duplex-Bench (ASRU 2025) is the most relevant public benchmark for this product. In its published table, the best smooth turn-taking latency was Moshi at 0.265 s, and Gemini Live was 1.301 s. The benchmark gives reusable metric definitions and a 727-sample test size.

### Cited Findings
**Human norms**
- Stivers et al. 2009 (PNAS): 10 languages; every language avoided overlap and kept silences short; average gap differed by language but "only within about 250 ms of the cross-language mean"; the delay distribution "peaks around zero in all ten languages"; denials were slower than confirmations by roughly 100-500 ms (significant in 7 of 10 languages) — [Stivers 2009, PubMed 19553212](https://pubmed.ncbi.nlm.nih.gov/19553212/) (verified via search summary of the abstract and full text)
- Levinson & Torreira 2015: gaps of "of the order of 200 ms" while language production takes "over 600 ms"; speakers begin planning early — [Frontiers in Psychology 2015](https://www.frontiersin.org/articles/10.3389/fpsyg.2015.00731/full) (snippet)
- Secondary summary: most transitions fall between about -100 ms and 500 ms; Heldner & Edlund report medians closer to 100 ms in Dutch, English and Swedish corpora (secondary, unverified against the original)

**Full-Duplex-Bench** ([arXiv 2503.04721v3](https://arxiv.org/html/2503.04721v3)) (verified)
- Tasks: pause handling, backchanneling, smooth turn-taking, user interruption
- Metrics:
  - Takeover (TO): binary; 0 if silent or backchannel, 1 otherwise
  - Takeover rate (TOR): mean TO. Pause and backchannel: lower is better. Interruption: higher is better (ideal 1)
  - Backchannel: segment under 1 s with fewer than two words
  - Backchannel frequency: events per second, computed only when TOR = 0
  - JSD: divergence between model and human backchannel timing, 0 to 1, lower is better
  - Smooth response latency: end of user speech to model start; computed only when TO = 1
  - Interruption quality: GPT-4o score 0-5 (coherence, relevance, adaptability); interruption latency
- Datasets (Table II): Candor pause 216; Candor smooth turn-taking 119; ICC backchannel 55; synthetic interruption 200; synthetic pause 137. Total 727
- Results (Table III, latency in seconds):

| Model | Pause TOR synth ↓ | Backchannel TOR ↓ | Smooth TOR ↑ | Smooth latency ↓ | Interrupt TOR ↑ | GPT-4o ↑ | Interrupt latency ↓ |
|---|---|---|---|---|---|---|---|
| dGSLM | 0.934 | 0.691 | 0.975 | 0.352 | 0.917 | 0.201 | 2.531 |
| Moshi | 0.985 | 1.000 | 0.941 | 0.265 | 1.000 | 0.765 | 0.257 |
| Freeze-Omni | 0.642 | 0.636 | 0.336 | 0.953 | 0.867 | 3.615 | 1.409 |
| Gemini Live (gemini-2.0-flash-live-001) | 0.255 | 0.091 | 0.655 | 1.301 | 0.891 | 3.376 | 1.183 |

- Column order inferred from table layout; the extraction did not label every column explicitly. Verify against the original table before quoting.

**Evaluation measures from Deepgram** (vendor): sequence alignment with `[EoT]` tokens, and start-of-turn latency measured from first speech after EoT to the next turn's first word; negative latency counted as a false positive — [Deepgram evaluation](https://deepgram.com/blog/evaluating-end-of-turn-detection-models) (verified)

### Inferences
- The benchmark exposes an important tension for Posthumous: pause handling (TOR should stay low) and interruption handling (TOR should approach 1) pull endpointing in opposite directions. Report both, not one.
- Posthumous's TTFA target (p50 ≤ 1.2 s, p95 ≤ 2.0 s) is about 6 times the ~200 ms human gap. That may be acceptable for grounded answers, but the response gap should be reported separately from TTFA. Full-Duplex-Bench's "smooth latency" is the closest analogue.
- Reusable test design: adopt the FDB metric definitions (TOR per category, backchannel frequency and JSD, interruption TOR and post-interrupt latency). Add a grounding check analogous to FDB's GPT-4o score, but with human rating on a sample, because Posthumous must check factual grounding against approved evidence. The benchmark's GPT-4o judge is not sufficient for that.
- Use a mixed test set of about 700 items (matching FDB's scale) across English and Vietnamese, with human-labelled end-of-turn timestamps.

### Gaps
- MOS and naturalness-score protocols for conversational voice: not researched in this session. No numeric MOS values quoted.
- MT-Bench-style voice evaluations: not researched.
- FDB model results for 2025-2026 systems (e.g. current Gemini Live, Moshi successors): not found. The table is from an earlier model generation.
- Human backchannel frequency norms: not quantified in sources read.

## Key Question 5: Vietnamese (tonal) and multilingual turn-taking, ASR and TTS issues

### Takeaway
Recent Vietnamese ASR work confirms tone confusion is a real error source and that code-switched Vietnamese-English is harder than monolingual speech. The sources read give abstract-level WER figures on different datasets, which are not comparable. No source found measured endpointing or turn-taking specifically for Vietnamese.

### Cited Findings
- TSPC (Sept 2025): Vietnamese-English code-switching ASR, 19.9% WER; motivation is that tone is often overlooked in Vietnamese ASR — [arXiv 2509.05983](https://arxiv.org/abs/2509.05983v3) (snippet; full text not checked)
- ViMedCSS (arXiv 2602.12911): models optimised for Vietnamese reduce sentence-level errors but are weaker on code-switched spans — [ViMedCSS](https://arxiv.org/pdf/2602.12911) (snippet)
- VietSuperSpeech (arXiv 2603.01894): 267-hour conversational Vietnamese corpus; WER "frequently degrade substantially" when models trained on read speech are used in conversation without adaptation — [arXiv 2603.01894](https://arxiv.org/html/2603.01894v1) (snippet)
- PiDA (arXiv 2606.12911): tonal confusion is a meaningful share of substitution errors; PhoWhisper-large 8.62% WER and wav2vec2-base 15.26% WER on FLEURS train — [arXiv 2606.12911](https://arxiv.org/pdf/2606.12911) (snippet; clean read speech, not conversational)

### Inferences
- Read-speech WER will overstate performance on conversational Posthumous input. Build the Vietnamese ASR test set from conversational, consented recordings, consistent with the project's test-subject decision.
- Endpointing trained on English pause patterns may misfire on Vietnamese final particles and tonal contours. Measure false cut-offs on Vietnamese turns separately.
- Code-switching (Vietnamese sentences with English terms) should be a named test slice for both ASR WER and EoT false-positive rate.

### Gaps
- No source found on Vietnamese turn-gap norms, or on whether Vietnamese speakers' gaps differ from the Stivers cross-language range (Vietnamese was not among the 10 languages in the sources read).
- No Vietnamese TTS prosody or latency study found.
- Smart Turn's Vietnamese accuracy: not published.

### Cross-cutting notes for Posthumous (applies to Key Questions 1-5)

Candidate parameters (to test, not adopt):
- Two-stage endpointing: VAD silence then turn classifier. Start with Flux defaults (eot_threshold 0.7; eot_timeout_ms 5000 as an upper bound). Test eager-threshold on/off.
- Metrics to report: first-audio latency p50/p95 (already in spec), smooth response gap (time from user end to response start), TOR for pauses (target near 0), interruption TOR (target near 1), post-interrupt latency, false EoT rate, backchannel rate. Keep loudness (-16 LUFS) as a separate audio-quality gate; no source here covers it.
- Test set: about 700 labelled items as in FDB, split across English, Vietnamese, and code-switched speech.
- Latency budget: run turn classifier on CPU (Smart Turn ~10-65 ms per decision, setup-dependent), so it does not consume the TTFA budget.

Source conflicts flagged:
- Smart Turn latency: 10-12 ms (vendor and README best case) vs 37-65 ms (third-party and cloud).
- Deepgram latency: p90 1 s on launch page vs median under 300 ms on Together AI card.
- Gemini model names (`gemini-3.8-live` vs `gemini-live-2.5-flash-native-audio`) not reconciled.

Unverified claims not used as numbers: OpenAI semantic-VAD 5 s silence (single forum post); Sesame non-turn-taking summary (secondary).
