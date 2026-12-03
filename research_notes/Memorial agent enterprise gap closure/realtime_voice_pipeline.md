# Realtime Voice Pipeline for a Cascaded (ASR, Grounded LLM, TTS) Voice Agent: Research Notes (2025-2026)

Scope: ElevenLabs Scribe realtime, Fish Audio streaming TTS, sentence-level LLM-to-TTS streaming, published voice-agent latency, filler cues, barge-in, and Vietnamese endpointing.

Verification status: research was limited by a per-turn search quota (one search returned "no more web_search tool calls remaining"). Most claims below come from primary vendor docs and blogs fetched directly. Items marked UNVERIFIED come from search snippets or were not fetched. Several vendor pages are undated; this is flagged where relevant.

Headline finding: with the current design (grounded answer completed before a single SSE event, then per-sentence TTS over HTTP), the p50 target of 1.2 s first audio is not reachable from published numbers. The grounded step alone is 1-3 s. First audio has to come from the first clause or sentence of the grounded answer while later sentences are still generating, and verification has to be scoped so it does not gate the first audio. See the budget section under the latency question.

---

## 1. ElevenLabs Scribe v2 Realtime: protocol, partials, commits, latency, Vietnamese, pricing

### Takeaway
Scribe v2 Realtime streams partial (revisable) and committed (final) transcripts over a WebSocket. Commits can be automatic (VAD silence threshold) or manual. Vendor latency claims (~150 ms to first partial) are not backed by a published methodology. Vietnamese support, WER and pricing were not confirmed from primary sources.

### Cited Findings
- Partial transcripts are the live transcript of the current segment and can be revised; committed transcripts are finalised segments and form the session history. Two commit modes: manual (developer decides, "during silences or other logical points") and automatic (VAD; "When a silence threshold is reached, the transcription engine will commit the transcript segment automatically") — [ElevenLabs blog, How Scribe v2 Realtime works](https://elevenlabs.io/blog/how-scribe-v2-realtime-works)
- Docs say manual is the default, but recommend the VAD strategy for client-side microphone integrations; set the strategy explicitly — [ElevenLabs docs, transcripts and commit strategies](https://elevenlabs.io/docs/eleven-api/guides/cookbooks/speech-to-text/realtime/transcripts-and-commit-strategies) (search-snippet level; not fetched in full)
- "Produces partial transcriptions in roughly 150ms of model latency"; the article does not state the clock start or stop — [ElevenLabs blog, real-time speech to text under 200ms](https://elevenlabs.io/blog/real-time-speech-to-text-under-200ms)
- Measurement definitions given by the same article: time to first partial = "From sending the first audio chunk to receiving the first non-empty partial"; partial-to-final lag = "From the last audio chunk of an utterance to the final hypothesis." The article's benchmark code starts its timer at `measure()`, not at first chunk send, so the prose and code definitions differ slightly — same source.
- Suggested chunk size "20-250ms of audio per chunk, with ~100ms recommended"; 100 ms of 16 kHz 16-bit mono is about 3,200 bytes — same source.
- Suggested end-of-speech timeouts: short "~200-400ms of silence" for finalisation, long "~800-1200ms" — same source (vendor guidance, not measured).
- Language coverage: "supports 90+ languages." Vietnamese is not named in the article; the full list is on a models reference page not fetched — [ElevenLabs blog, real-time speech to text under 200ms](https://elevenlabs.io/blog/real-time-speech-to-text-under-200ms)
- WER: the article describes the method ("WER on the finalized transcript against a human reference") but gives no figure — same source.
- Pricing: no figures in the fetched article; only "create a free ElevenLabs account" — same source. Free-tier realtime allowance: UNVERIFIED.
- Launch-post claim of "live transcription in under 150 ms" appears in a search snippet only (UNVERIFIED as a measurement) — [ElevenLabs blog, introducing Scribe v2 realtime](https://elevenlabs.io/blog/introducing-scribe-v2-realtime)

### Inferences
- Use VAD commit mode from the browser for the first pass, and keep the Pipecat Smart Turn decision as a separate end-of-turn signal. Two silence-based decisions (ASR VAD commit and the browser turn detector) can disagree. Pick one authoritative end-of-turn signal and log both to measure disagreement.
- The ~200-400 ms silence finalisation guidance alone consumes a third or more of the 1.2 s p50 budget. Tune it on your own recordings rather than the default.
- The batch Scribe path you use today adds a full upload round trip. Moving to realtime removes that, but only the partials are useful before end-of-turn; the final committed transcript still arrives after the silence timeout.

### Gaps
- No primary-source WER or accuracy figure for Vietnamese, or for English on conversational audio. Run an in-house WER test on Vietnamese and English clips before committing.
- No pricing or free-tier figures from primary sources.
- Partial-to-final lag numbers are not published. Measure it.
- Whether the realtime token endpoint can be used from the browser with the same billing model: not verified.

---

## 2. Fish Audio streaming TTS over WebSocket: protocol, TTFB, chunking, latency mode, Vietnamese

### Takeaway
Fish's live TTS WebSocket (`wss://api.fish.audio/v1/tts/live`) takes incremental text and returns audio chunks, with server-side buffering controlled by `chunk_length` and `min_chunk_length` and a `flush` event for forced synthesis. Fish publishes no time-to-first-audio number for this endpoint, so the 1.2 s and 300 ms targets cannot be checked against vendor figures.

### Cited Findings
- Auth is a Bearer token. Optional `model` header; documented values: `s1`, `s2-pro`, `s2.1-pro`, `drama-3`, `s3-pro`, `s3-pro-free`. Unrecognised or omitted values fall back to `s2.1-pro`. `s1` is deprecated and "will be retired on December 31, 2026" (today is 3 Dec 2026; this matters for any `s1` use) — [Fish Audio, TTS live WebSocket API reference](https://docs.fish.audio/api-reference/endpoint/websocket/tts-live)
- Client message order: `start` (once, first; `request.text` typically empty), repeated `text`, optional `flush`, then `stop`. Server sends repeated `audio` (binary; concatenate) and one `finish` with `reason` `stop` or `error`. Clients should ignore unknown events — same source.
- `chunk_length`: default 300, range 100-300, "text segment size for processing." `min_chunk_length`: default 50, range 0-100, "minimum number of characters before a new chunk is split off." `flush` "forces immediate synthesis of buffered text." After `stop`, remaining buffered text is synthesised before `finish` — same source.
- `latency` parameter: `low`, `normal`, `balanced` (default). Documented trade-off: "normal: best quality, balanced: reduced latency, low: lowest latency." No ms figures given — same source.
- Audio: `format` wav, pcm, mp3 (default), opus; sample rate defaults to 44100 Hz (48000 Hz for opus); mp3 bitrate 64/128/192; opus bitrate options. `language` is BCP-47 used for text normalisation and word-timestamp alignment only, "does not change the voice" — same source.
- Fish's SDK guidance recommends WebSocket when text arrives incrementally (LLM tokens) and HTTP when full text is already available; the WebSocket "automatically buffers incoming text" — [Fish Audio realtime streaming](https://docs.fish.audio/features/realtime-streaming) (search-snippet level)
- A Fish-hosted blog claims millisecond-level first-byte times; the same snippet notes Fish "doesn't expose granular control over chunk size or buffer behaviour." This is a vendor claim, not a benchmark — [Fish Audio blog, streaming audio output](https://fish.audio/blog/tts-api-streaming-audio-output/) (UNVERIFIED as a figure)
- Vietnamese quality for `s2.1-pro` / `s3-pro`: no published Vietnamese MOS, CER or per-language figure found. UNVERIFIED.

### Inferences
- Send `chunk_length` at the low end (for example 100-150 characters) for the first chunk only if measured TTFA improves; the default 300 may delay the first audio for long sentences. Test with `min_chunk_length` at 0-50 for the first flush, and tune against measured TTFA.
- Use `latency: "low"` or `"balanced"` for the first sentence and `"normal"` for later sentences only if quality allows, since the doc describes the trade-off but gives no numbers. Check for audible seams between chunks.
- Calling `flush` at each clause boundary (comma, semicolon, dash, or sentence end) gives the fastest first audio. Prosody across clause joins is the risk; test it on Vietnamese tonal text.
- Keep one WebSocket per turn, not per sentence, to avoid a handshake before each sentence.

### Gaps
- No TTFA or TTFB figure from Fish's own documentation. Benchmark `s2.1-pro` and `s3-pro` from your region: time from `text` send to first `audio` event, p50 and p95, over at least 100 turns per language.
- No Vietnamese quality or latency data.
- Pricing and concurrency limits: not fetched.
- The `s3-pro-free` model is listed; its latency and quality relative to `s3-pro` are unknown.

---

## 3. Sentence-level streaming of LLM output into TTS: buffering rules, aggregation, prosody

### Takeaway
Clause-level flushing gives earlier first audio; full-sentence flushing preserves prosody. The usual compromise is to flush the first clause quickly and then sentences. Framework-specific rules (Pipecat and LiveKit aggregators) were not verified in this session because the search quota ran out. Treat the specific rules below as design guidance, not framework documentation.

### Cited Findings
- Fish's `min_chunk_length` default of 50 characters and `chunk_length` of 100-300 characters (see section 2) define the server's own split behaviour — [Fish Audio TTS live API](https://docs.fish.audio/api-reference/endpoint/websocket/tts-live)
- Fish's `flush` is the explicit mechanism to force synthesis of buffered text — same source.

### Inferences
- Recommended buffer policy to test: (a) flush the first buffered clause once it reaches about 6-10 words or a clause boundary, whichever comes first, and only after the grounded answer has started producing text; (b) flush subsequent text at sentence boundaries; (c) never flush a fragment shorter than about 3 words unless it ends a sentence, to avoid unnatural prosody. These thresholds are not from a published source; A/B test them.
- Vietnamese has clause-final particles and tones, so avoid splitting mid-phrase on particle words. Use punctuation and a short lookahead, not word count alone.

### Gaps
- Pipecat and LiveKit Agents aggregation rules (for example how their sentence aggregators treat abbreviations, numbers and Vietnamese) were not fetched. Check their TTS text-aggregator source before relying on defaults.
- No published study quantifies prosody loss from clause-level flushing.

---

## 4. Published voice-to-voice latency numbers (Pipecat, LiveKit, Vapi, Retell, OpenAI Realtime, Gemini Live) and how measured

### Takeaway
Vendor and component numbers are available for the end-of-turn model and the interruption model, but this session did not retrieve published end-to-end voice-to-voice p50/p95 figures from Pipecat, LiveKit, Vapi, Retell, OpenAI Realtime or Gemini Live. This is the main evidence gap.

### Cited Findings
- Smart Turn v3.2 (Pipecat): "Runs in as little as 10ms on some CPUs, and under 100ms on most cloud instances"; "inference completing in around 65ms on a standard 1x instance" (Pipecat Cloud, `LocalSmartTurnAnalyzerV3`) — [Pipecat docs, Smart Turn overview](https://docs.pipecat.ai/server/utilities/turn-detection/smart-turn-overview). Model is about 8M parameters, Whisper Tiny backbone, per the same page. This is model inference only, not end-of-turn decision latency including silence waiting.
- Scribe partial latency: ~150 ms model latency (vendor), see section 1.
- Scribe timing definitions (first partial, partial-to-final lag) are given in section 1 and are the only measurement definitions found in this session.
- LiveKit adaptive interruption: default start and end cooldowns of 1.0 s each; "adds minimal latency to the interruption pipeline" (no ms figure) — [LiveKit docs, adaptive interruption handling](https://docs.livekit.io/agents/logic/turns/adaptive-interruption-handling.md)
- FireRedChat (arXiv 2509.06502): search snippet reports response latency of 140 ms for LiveKit and 170 ms for FireRedChat, with false barge-in rates of 33.4% (LiveKit), 78.1% (Ten) and 10.2% (FireRedChat). Full-text fetch failed (PDF text not extractable), so these numbers are UNVERIFIED and should be checked against the paper before use. The paper is 2025 (arXiv 2509).

### Inferences
- Budget framing (to be checked against measurements): interruption and end-of-turn decision costs are tens to low hundreds of milliseconds each; the dominant items are the silence timeout, the grounded pipeline, and TTS time to first audio. The 1.2 s p50 target is therefore a pipeline-design question, not a model-selection question.
- Rough budget (inference, not sourced): end-of-speech silence 0.2-0.4 s + final ASR 0.1-0.2 s + end-of-turn model 0.05-0.1 s + grounded first clause X + TTS TTFA Y + audio start 0.05 s. For p50 at 1.2 s, X + Y must be at most about 0.6-0.8 s. A full grounded answer (1-3 s) cannot be on the critical path. The grounded pipeline has to emit a first speakable clause early, or the first audio must come from a short, non-grounded acknowledgement that is clearly not a factual claim.
- The current SSE design ("one event" with the complete answer) puts the full grounded answer on the critical path. Changing to streamed per-sentence SSE events is the single biggest structural change needed for the targets.

### Gaps
- No published p50/p95 voice-to-voice figures retrieved from any named platform. Next step: fetch the Pipecat and LiveKit latency or metrics docs (their metrics modules report TTFB and end-of-turn timings), and the OpenAI Realtime and Gemini Live latency docs.
- How each vendor measures voice-to-voice (clock start at user speech end vs last audio sample; whether the TTS first byte counts) was not retrieved.
- Your own measurement plan is the reliable route: timestamp (a) user speech end per the browser VAD, (b) end-of-turn decision, (c) ASR final, (d) LLM first token, (e) first clause flushed, (f) first TTS audio byte, (g) first audio played through the Web Audio output. Report p50 and p95 per language.

---

## 5. Filler and thinking-cue strategies to mask a slow grounded step

### Takeaway
No published user-perception study on filler timing was retrieved in this session. Design guidance (not sourced) is to play a short cue only if the first real audio is not ready within a threshold, and to avoid fillers that sound like factual claims.

### Cited Findings
- None retrieved with a numeric result in this session.

### Inferences
- Trigger a filler only when no speakable text has been produced within about 600-800 ms after end-of-turn. Keep it under about 1 s. A filler that plays when the real answer would start within 200 ms adds latency and is worse than silence. These thresholds are inferred from the 1.2 s target, not from user studies.
- Make the filler a short, neutral acknowledgement ("Let me check that") and never a factual claim. Grounding rules must still hold for any spoken text.
- Vietnamese fillers need native-speaker review for register; do not translate English fillers directly.
- Use a pre-rendered filler clip per language (cached TTS) so the filler itself does not add TTS latency.

### Gaps
- No perception study on filler timing or length was retrieved. Run an A/B test with the team's own pilot users, measuring perceived latency and trust.
- Whether fillers reduce abandonment or increase turn collisions was not verified.

---

## 6. Barge-in: echo cancellation, false barge-in from backchannels, truncation, resume

### Takeaway
Energy-based barge-in is unreliable: a simple energy-threshold detector fired on a large share of backchannels and noise in one reported study. Acoustic or model-based adaptive interruption helps, but no primary published false-interruption figure was confirmed. Browser echo cancellation was not researched in this session.

### Cited Findings
- Duplex Conversation (arXiv 2205.15060, 2022): rule-based barge-in produced false interruptions in the large majority of cases in the authors' traffic (reported as 89% of detected interruptions, with 11% true barge-in requests). Pre-2025; older context — [arXiv 2205.15060](https://arxiv.org/pdf/2205.15060)
- Deepgram blog (secondary report of arXiv 2608.25218 and an Interspeech 2025 paper): an energy-threshold detector scored against 30 hours of annotated conversation fired on 45% of backchannels and non-speech noise, rising to 52% in casual talk; listeners backchanneled about seven times more often than they interrupted. Pitch-based agreement with listener judgements of feedback clips was 36-49% for basic pitch measures and 60-77% for fuller representations — [Deepgram blog, backchannels vs interruptions](https://deepgram.com/blog/backchannels-vs-interruptions-voice-agents). These are vendor-reported and not checked against the papers.
- LiveKit adaptive interruption: model analyses acoustic signals rather than fixed thresholds, runs after VAD, does not wait for a transcript, "meant to be used with any spoken language" and may perform better in English; falls back to VAD if LiveKit Inference is unavailable — [LiveKit docs](https://docs.livekit.io/agents/logic/turns/adaptive-interruption-handling.md)
- Deepgram: backchannel models trained on two languages "perform poorly on an unseen third"; the English token list "is English-only, and inventories don't transfer"; advises QA of each language's backchannel forms before release — same Deepgram source.
- NVIDIA NeMo Labs voice agent: uses a 78-phrase backchannel list and end-of-utterance / end-of-backchannel tokens from the ASR model — [NVIDIA docs](https://docs.nvidia.com/nemo/labs-voice-agent/about/core-concepts/speech-pipeline/turn-taking-backchannels.md) (search-snippet level)
- Twilio guidance separates barge-in, backchannel and background-noise handling as three problems — [Twilio blog](https://www.twilio.com/en-us/blog/insights/ai-voice-agent-interruption-handling) (search-snippet level)

### Inferences
- For the 300 ms barge-in-stop target: stop TTS playback on VAD onset with a short confirmation (for example 150-250 ms of speech) rather than waiting for a transcript. Confirmation delay plus playback fade must fit inside 300 ms. Measure this directly; the confirmation window is the trade-off against false stops on "mm-hm".
- Backchannel handling: do not cancel playback on single short tokens ("mm", "ừ", "vâng", "dạ"). Vietnamese backchannel forms need their own list, validated by a native speaker, since English lists do not transfer.
- Truncation: on interruption, truncate the assistant message in context to the text whose audio actually played (use per-sentence playback timestamps from the Web Audio clock). Do not store the full generated answer as heard. This is a design recommendation; no published study checked it.
- Resume: after a false barge-in (backchannel), resume from the cut point rather than regenerating. Keep the TTS audio queue so resume is possible within the same turn.
- Echo cancellation: use the browser's built-in acoustic echo cancellation (getUserMedia `echoCancellation: true`) and check its residual on laptop speakers versus headphones. Not verified from a primary source in this session.

### Gaps
- No primary published false-barge-in rate for production systems that is independently verified (FireRedChat figures are UNVERIFIED, see section 4).
- No data on browser AEC residual echo levels for Fish output on laptop speakers.
- No study on the effect of context truncation on answer quality.

---

## 7. Vietnamese endpointing: tonal pause patterns, Smart Turn v3 and LiveKit detector coverage

### Takeaway
Smart Turn v3.2 lists Vietnamese among 23 supported languages. LiveKit's turn detector language lists conflict across its own documentation and PyPI release. No published Vietnamese endpointing accuracy or pause-pattern study was found. Vietnamese must be validated in-house before the 3% false cut-off target can be claimed.

### Cited Findings
- Smart Turn v3.2 supports 23 languages including Vietnamese: "Arabic, Bengali, Chinese, Danish, Dutch, German, English, Finnish, French, Hindi, Indonesian, Italian, Japanese, Korean, Marathi, Norwegian, Polish, Portuguese, Russian, Spanish, Turkish, Ukrainian, Vietnamese" — [Pipecat smart-turn repository](https://github.com/pipecat-ai/smart-turn). The page does not give per-language accuracy. The page title says v3.2; the Hugging Face weights link is `pipecat-ai/smart-turn-v3`; the page does not explain the difference.
- Smart Turn accuracy: the page says v3 maintains or improves accuracy across supported languages relative to v2 (per Daily's announcement, search-snippet level), with no per-language breakdown — [Daily blog, Smart Turn v3](https://www.daily.co/blog/announcing-smart-turn-v3-with-cpu-inference-in-just-12ms/)
- A third-party Portuguese evaluation found high false alarms (search-snippet level, source not confirmed; UNVERIFIED as a figure). Indicates per-language checks are needed.
- LiveKit audio turn detector (current docs): 14 languages (English, Arabic, German, Spanish, French, Hindi, Indonesian, Italian, Japanese, Korean, Dutch, Portuguese, Turkish, Chinese). Vietnamese is not listed — [LiveKit docs, turn detector](https://docs.livekit.io/agents/logic/turns/turn-detector.md)
- LiveKit MultilingualModel: "English and 13 other languages" per docs; a PyPI release (1.4.6) lists 14 languages including Russian and Hindi but not Arabic — [PyPI, livekit-plugins-turn-detector 1.4.6](https://pypi.org/project/livekit-plugins-turn-detector/1.4.6/). Sources conflict on Arabic and Russian; Vietnamese is absent from both lists.
- LiveKit's adaptive interruption page says the model is "meant to be used with any spoken language" (section 6), which is a different component from the turn detector.

### Inferences
- On the language coverage evidence alone, Smart Turn v3.2 is the only one of the two that names Vietnamese. Use it for Vietnamese, subject to validation.
- The 3% false cut-off target needs a labelled Vietnamese test set. Build 200+ Vietnamese end-of-turn examples with pauses inside sentences (tonal and particle-final), hesitation, and real turn ends; measure false cut-off rate and missed end-of-turn latency per language.
- Vietnamese syllable-based speech may produce short mid-sentence pauses at particle words ("nhé", "ạ", "à"); a fixed silence timeout will cut these. Combining Smart Turn with a short silence floor (for example not less than 200-300 ms) and a lexical check on the ASR partial (for example the transcript ends with a particle) is a hypothesis to test, not a published result.

### Gaps
- No published Vietnamese pause-duration or endpointing study was found.
- No Vietnamese-specific accuracy for Smart Turn or LiveKit turn detector.
- Need to confirm current LiveKit language list in its release notes before relying on it.

---

## Summary of verified numbers (for the report writer)

| Item | Figure | Status | Source |
|---|---|---|---|
| Scribe realtime first partial | ~150 ms model latency | Vendor claim | ElevenLabs blog |
| Scribe realtime languages | 90+ | Vendor claim, Vietnamese not named | ElevenLabs blog |
| Scribe silence finalisation guidance | 200-400 ms short, 800-1200 ms long | Vendor guidance | ElevenLabs blog |
| Fish live TTS chunk_length | default 300, range 100-300 | Documented | Fish API reference |
| Fish min_chunk_length | default 50, range 0-100 | Documented | Fish API reference |
| Fish latency modes | low, normal, balanced (default) | Documented, no ms | Fish API reference |
| Fish `s1` retirement | 31 Dec 2026 | Documented | Fish API reference |
| Fish TTFA | none published | Gap | none |
| Smart Turn v3.2 languages | 23, includes Vietnamese | Documented | Pipecat repo |
| Smart Turn v3.2 inference | ~65 ms on 1x cloud instance; 10-100 ms CPU | Documented | Pipecat docs |
| Smart Turn accuracy per language | none published | Gap | none |
| LiveKit turn detector languages | 14, no Vietnamese | Documented; sources conflict on two languages | LiveKit docs, PyPI |
| LiveKit adaptive interruption cooldowns | 1.0 s start, 1.0 s end (defaults) | Documented | LiveKit docs |
| Energy-threshold false backchannel trigger | 45% (52% casual) | Vendor-reported secondary | Deepgram blog |
| FireRedChat false barge-in | 33.4% LiveKit, 10.2% FireRedChat | UNVERIFIED (snippet) | arXiv 2509.06502 |
| Published p50/p95 voice-to-voice | none retrieved | Gap | none |

## Recommended next steps (in order)

1. Build a measurement harness in the Next.js app with per-stage timestamps (listed in section 4). This produces the only trustworthy p50/p95 for these targets.
2. Restructure the answer path to stream per-sentence SSE events, so the first sentence can reach TTS while later grounding and style steps run. Keep verification of each sentence before it is spoken, and measure its cost.
3. Benchmark Fish `s2.1-pro` and `s3-pro` TTFA with `latency` low/balanced and `chunk_length` 100-300 for English and Vietnamese.
4. Build a labelled English and Vietnamese end-of-turn set and measure false cut-off with Smart Turn v3.2, with and without a silence floor.
5. Build a barge-in test with backchannels in both languages; measure stop latency and false-stop rate.
6. Fetch the Pipecat and LiveKit latency or metrics documentation and the OpenAI Realtime and Gemini Live latency docs to close the published-benchmark gap.
