# OpenAI Realtime API and ChatGPT voice: turn-taking teardown

Research date: 2026-12-07. Public sources only. No credentials, no paid API calls.

## Method and grading

- **VERIFIED**: read from an official OpenAI page fetched in this pass on 2026-12-07 (or, for third-party pages, opened and read). WebFetch returns a model-processed extraction, not raw HTML. Quoted fragments are as extracted; where I could not confirm the exact wording I paraphrase.
- **SNIPPET-ONLY**: seen only in search-result text; page not opened.
- **UNVERIFIED**: memory, inference, or carried from the existing notes without a re-check in this pass.
- Existing notes were checked against these fetches. The reconciliation is in the first section.
- Pages fetched with no date shown: the VAD guide, conversations guide, Realtime guide, WebRTC guide, client-events reference. The changelog is undated but its latest entry is 19 Nov 2026.
- Not fetched: the ChatGPT Help Center voice FAQ (carried from the earlier pass), the OpenAI cookbook, the openai-agents-python Realtime source, and the Realtime WebSocket guide. The GPT-Live guide URL (`/api/docs/guides/gpt-live`) returned HTTP 404.

## Reconciliation with existing notes

Scope: `research_notes/Conversational agent turn-taking benchmarks/commercial_realtime_apis.md`, `reports/Conversational agent reverse-engineering v2.md` (the existing note's path is `research_notes/Conversational agent reverse-engineering v2.md`, which does not exist; the file is under `reports/`), and `research_notes/Conversational agent turn-taking benchmarks/code_audit_of_v2_bugs.md`. The code audit makes no OpenAI-specific claims.

### Confirmed

- Default VAD type is `server_vad` for sessions and models that support VAD. VERIFIED (VAD guide, extraction).
- VAD is enabled by default for Realtime sessions. VERIFIED (conversations guide).
- `server_vad` defaults: `threshold` 0.5, `prefix_padding_ms` 300, `silence_duration_ms` 500. VERIFIED (client-events reference, extraction). Note: the VAD guide shows 0.5, 300 and 500 only in a sample config and does not label them defaults.
- `create_response` and `interrupt_response` both default to `true`, in both VAD modes. VERIFIED (client-events reference, extraction). This resolves the earlier note's open item; the VAD guide still states no default for either.
- `silence_duration_ms` is `server_vad` only; `semantic_vad` has no equivalent. VERIFIED (client-events reference).
- `eagerness` is `semantic_vad` only, accepts low/medium/high/auto, defaults to `auto`, and `auto` equals `medium`. VERIFIED (VAD guide and client-events reference).
- `eagerness` low lets the user take their time; high chunks audio as soon as possible. VERIFIED (VAD guide, paraphrased in extraction).
- Interruption flow: VAD cancels the in-progress response, `response.done` arrives with status cancelled, client stops playback and sends `conversation.item.truncate` with `audio_end_ms`. WebRTC/SIP truncates unplayed audio server-side. VERIFIED (conversations guide).
- Setting `interrupt_response` and `create_response` to false keeps VAD events but stops automatic responses. VERIFIED (conversations guide and client-events reference).
- Setting `turn_detection` to `null` disables VAD; client must drive turns. VERIFIED (client-events reference).
- Realtime API Beta removed 12 May 2026. VERIFIED (changelog).
- GPT-Realtime-2 released 7 May 2026; GPT-Realtime-2.1 released 6 Jul 2026 with improved handling of silence, noise and interruptions. VERIFIED (changelog). Specifics not given.
- GPT-Live-Transcribe released 28 Jul 2026 for low-latency streaming transcription. VERIFIED (changelog).
- GPT-Live standby option "pauses inference during inactivity" (19 Nov 2026). VERIFIED in substance (changelog, extraction). The earlier note's verbatim quote is not confirmed as exact wording.
- gpt-realtime launch (28 Aug 2025) credits the single-model design with reducing latency; no figure given. VERIFIED in substance (launch post). The earlier note's verbatim quote is not confirmed.
- Realtime guide names "barge-in, low first-audio latency, natural turn taking" as needs it serves. VERIFIED in substance (Realtime guide). No figures.
- Push-to-talk "not waiting for a VAD timeout" wording. VERIFIED in substance (conversations guide).
- Agora's GPT-Live latency study exists and states OpenAI did not publish a latency figure at launch. VERIFIED (Agora post, fetched; see Key question 6). Earlier note graded it SNIPPET; now opened.

### Corrected or added

- **New parameter `idle_timeout_ms`** (server_vad only): integer or null, range 5000 to 30000, no default stated. VERIFIED (client-events reference, extraction). Not in the earlier note.
- **New semantic_vad maximum wait times**: 8 s for low, 4 s for medium, 2 s for high. VERIFIED (client-events reference, extraction). Corroborated by a SNIPPET from the Java SDK javadoc (`javadoc.io/.../RealtimeSession.TurnDetection.SemanticVad.html`, snippet only). The earlier note did not record these.
- **semantic_vad mechanism**: the VAD guide describes a "semantic classifier" that waits longer when speech trails off and responds sooner after a definitive statement. The client-events reference says semantic_vad "uses a turn-detection model alongside VAD." The earlier v2 report says it scores "semantic completion directly on audio". OpenAI does not say the classifier runs directly on raw audio. **Correction: this is UNVERIFIED.**
- **v2 report, AEC row for OpenAI**: "WebRTC native AEC3; warns against raw WS without AEC". **Not confirmed.** The conversations guide, WebRTC guide and Realtime guide contain no echo, AEC or AEC3 text, and no warning about WebSocket and echo. The WebRTC guide's example calls `getUserMedia({ audio: true })` with no constraints. **Correction: remove the attribution to OpenAI or mark it UNVERIFIED.** Recommending WebRTC over WebSocket is documented (see Key question 5), but the AEC part is not.
- **v2 report, thinking-cue row for OpenAI**: "Natural vocalised hesitation ('Hmm…')". **Not documented.** No OpenAI page read describes filler or hesitation audio. **Correction: UNVERIFIED.**
- **Earlier note's quote for Oct 15, 2026 changelog** ("Your app can act while your user is speaking."): the changelog extraction shows the entry as "Feature · Model: gpt-live-1 · Model: gpt-6-luna · API: v1/live/sessions" with body text "lets apps act while the user is still speaking, through native Decisions integration in GPT-Live." **The verbatim headline is not confirmed; the substance is.** The changelog has no separate headlines in this extraction.
- **Earlier note's "Realtime conversations guide ... WebSocket truncation quote 'doesn't have enough information to precisely align transcript and audio'"**: not re-seen in this pass. The extraction did confirm the related point: truncation "removes the unplayed portion" and "doesn't provide a truncated transcript". **Substance confirmed; quote UNVERIFIED in this pass.**
- **Earlier note's date for The Batch article**: "date not confirmed". **Now dated 15 May 2026** (fetched). The article's attribution to OpenAI is not explicit (see Key question 6).
- **Earlier note's "Agora blog ... date unknown"**: **dated 10 Jul 2026** (fetched; testing on 9 Jul 2026).
- **Earlier note's "Gemini" items**: out of scope for this pass and not re-checked.

### Could not confirm

- ChatGPT Help Center claims (listening while speaking, "interruptions can still happen", "should follow the latest part of the conversation"): carried from the earlier pass; not re-fetched here.
- The gpt-realtime launch's "This reduces latency, preserves nuance in speech" as an exact quote: substance confirmed, wording not.

## Key question 1: what semantic_vad does and what eagerness maps to

### Takeaway
semantic_vad is a turn-detection model on top of VAD. It waits longer when speech trails off and responds sooner after a definitive statement. `eagerness` (low / medium / high / auto) sets how long it waits; `auto` equals `medium`. Published maximum waits are 8 s (low), 4 s (medium) and 2 s (high). No default for `type: semantic_vad` itself is stated in the reference extraction.

### Cited Findings
- semantic_vad "uses a semantic classifier to detect when the user has finished speaking"; waits longer on trailing speech and responds sooner after a definitive statement. VERIFIED (paraphrase), [Realtime VAD guide](https://developers.openai.com/api/docs/guides/realtime-vad), undated, fetched 2026-12-07.
- eagerness default is `auto`, equivalent to `medium`. VERIFIED, [Realtime VAD guide](https://developers.openai.com/api/docs/guides/realtime-vad) and [client events reference](https://developers.openai.com/api/reference/resources/realtime/client-events), both fetched 2026-12-07.
- `low`: lets the user take their time (suited to uninterrupted speech or larger transcript chunks). `high`: chunks audio as soon as possible (suited to more frequent responses or faster transcription events). VERIFIED, [Realtime VAD guide](https://developers.openai.com/api/docs/guides/realtime-vad).
- The VAD guide gives no separate description of `medium`. VERIFIED absence.
- Maximum wait times: low 8 s, medium 4 s, high 2 s; auto = medium. VERIFIED, [client events reference](https://developers.openai.com/api/reference/resources/realtime/client-events) (extraction). SNIPPET corroboration: [Java SDK javadoc, SemanticVad](https://javadoc.io/static/com.openai/openai-java/4.7.2/com/openai/models/realtime/RealtimeSession.TurnDetection.SemanticVad.html).
- `eagerness` applies only to `semantic_vad`. VERIFIED, [client events reference](https://developers.openai.com/api/reference/resources/realtime/client-events).
- Enabling: `session.audio.input.turn_detection.type = "semantic_vad"` (the GA session shape). SNIPPET, [Realtime VAD guide](https://developers.openai.com/api/docs/guides/realtime-vad) search result; the snippet was cut before the full JSON.

### Inferences
- The 8 / 4 / 2 s figures are maximum waits for an incomplete utterance, not a fixed silence timer. This reading comes from the word "maximum" in the reference extraction plus the classifier description. UNVERIFIED as to exact semantics.
- Because semantic_vad has no `silence_duration_ms`, end-of-turn timing under semantic_vad is not configured as a silence threshold. Inferred from the mode-scoping table (VERIFIED) and the classifier description.

### Gaps
- Exact classifier inputs (audio only, transcript, or both) and whether it uses the words: not stated. The "on audio" wording in the v2 report is unconfirmed.
- Whether `medium` has its own description or wait time beyond the 4 s maximum: not found.
- Whether a cookbook or Agents SDK example shows semantic_vad values: not checked (no cookbook sample surfaced in search).

## Key question 2: server_vad defaults; what silence_duration_ms and prefix_padding_ms control

### Takeaway
`server_vad` defaults: `threshold` 0.5, `prefix_padding_ms` 300, `silence_duration_ms` 500, `create_response` true, `interrupt_response` true. `silence_duration_ms` is the silence needed to end a user turn; `prefix_padding_ms` is audio kept from before detected speech onset. Ranges are only published for `threshold` (0.0 to 1.0) and `idle_timeout_ms` (5000 to 30000).

### Cited Findings (full table, server_vad and semantic_vad)

| Parameter | Mode | Type / range | Published default | Source status |
|---|---|---|---|---|
| `type` | session | `server_vad` / `semantic_vad` | `server_vad` for VAD-supporting sessions | VERIFIED, [VAD guide](https://developers.openai.com/api/docs/guides/realtime-vad) |
| `threshold` | server_vad | number, 0.0 to 1.0 | 0.5 | VERIFIED, [client events reference](https://developers.openai.com/api/reference/resources/realtime/client-events) |
| `prefix_padding_ms` | server_vad | integer, range not stated | 300 ms | VERIFIED default; description "audio to include before the VAD detected speech" carried from earlier pass, UNVERIFIED in this pass |
| `silence_duration_ms` | server_vad | integer, range not stated | 500 ms | VERIFIED default; description "duration of silence to detect speech stop" carried from earlier pass, UNVERIFIED in this pass |
| `idle_timeout_ms` | server_vad | integer or null, 5000 to 30000 | no default stated | VERIFIED (new), client events reference |
| `create_response` | both | boolean | true | VERIFIED, client events reference (VAD guide states none) |
| `interrupt_response` | both | boolean | true | VERIFIED, client events reference (VAD guide states none) |
| `eagerness` | semantic_vad | low / medium / high / auto | auto (= medium) | VERIFIED |

- The VAD guide's sample config uses threshold 0.5, prefix 300 and silence 500, but does not label them as defaults. VERIFIED.
- `threshold`: "a higher threshold will require louder audio to activate the model." VERIFIED (VAD guide, paraphrase).
- `idle_timeout_ms`: the reference says it is currently supported only in server_vad mode. VERIFIED (client events reference, extraction).
- If `create_response` and `interrupt_response` are both false, the model never responds automatically, but VAD events are still emitted. VERIFIED (client events reference).
- `create_response` and `interrupt_response` are "only used in speech-to-speech conversations"; in transcription sessions VAD only chunks audio. VERIFIED (VAD guide, paraphrase).

### Inferences
- With the defaults, a server_vad turn ends about 500 ms after the last detected speech. This is a configuration fact, not a measured latency. Inferred from the defaults.
- `prefix_padding_ms` at 300 ms means each detected turn starts with up to 300 ms of audio from before VAD fired, so the first word is not clipped. Inferred from the description.

### Gaps
- Ranges for `prefix_padding_ms` and `silence_duration_ms` are not stated on any page read.
- How these values behave in GPT-Live sessions (different endpoint; see Key question 7): not documented in pages read.

## Key question 3: interruption and barge-in

### Takeaway
With VAD enabled, the server detects user speech, cancels the in-progress response, and starts a new turn. The client must stop local playback on `input_audio_buffer.speech_started`, record heard audio, and send `conversation.item.truncate` with `audio_end_ms`. Over WebRTC or SIP, the server truncates unplayed audio itself. No minimum interruption duration is documented.

### Cited Findings
- Interruptions are handled automatically: the service detects user speech, halts the reply and begins a new one. VERIFIED (paraphrase), [Realtime conversations guide](https://developers.openai.com/api/docs/guides/realtime-conversations), undated.
- On `input_audio_buffer.speech_started` the client should immediately stop playback, discard queued audio for that item, and record how much audio was heard. VERIFIED (conversations guide).
- On VAD interruption the server cancels the response and sends `response.done` with status `cancelled`. The client should not wait for that event before stopping playback or truncating. VERIFIED (conversations guide).
- `conversation.item.truncate` takes item ID, content index and played duration as `audio_end_ms`; it removes the unplayed portion from the conversation. VERIFIED (conversations guide). The example truncates after 1.5 s of playback.
- Truncation does not provide a truncated transcript. VERIFIED (conversations guide, paraphrase).
- Over WebRTC or SIP, "the server will automatically truncate unplayed audio when there's a user interruption", because the server manages the output buffer and knows the playback position. Over WebSocket the client manages playback and must send truncation itself. VERIFIED (conversations guide, paraphrase).
- Earlier-pass quote that the model "doesn't have enough information to precisely align transcript and audio": substance (no exact alignment) is consistent with the above; exact wording UNVERIFIED in this pass.

### Inferences
- Barge-in detection is the VAD speech-start event, so `threshold` and `prefix_padding_ms` govern when barge-in fires. Inferred from the flow; no page states this link.
- Under semantic_vad, interruption timing is governed by the classifier and eagerness rather than `silence_duration_ms`. UNVERIFIED.

### Gaps
- Minimum speech duration or word count before a barge-in fires: not documented on any page read. Not found.
- Whether a short utterance during model speech is treated differently from a long one: not documented.
- `interrupt_response` controls whether ongoing responses are cancelled; no published guidance on keeping it false while still handling interruptions manually beyond the pattern above.

## Key question 4: backchannels and filler behaviour

### Takeaway
No OpenAI page read documents backchannel output ("mm-hmm") while the user speaks, nor filler or hesitation audio. The only support is absence, plus product wording in ChatGPT help (carried from the earlier pass) that Live can listen while speaking.

### Cited Findings
- Conversations guide, Realtime guide and WebRTC guide: no mention of backchannels. VERIFIED absence (extractions, 2026-12-07).
- "Live can listen and speak at the same time" and interruption while ChatGPT responds: carried from earlier pass, [OpenAI Help Center, ChatGPT voice](https://help.openai.com/en/articles/8400625-voice-mode-faq). Not re-fetched in this pass.
- Changelog 19 Nov 2026: standby pauses inference during inactivity. VERIFIED (changelog, extraction). This is pausing, not backchannel output.
- Changelog 15 Oct 2026: lets apps act while the user is still speaking, via a native Decisions integration. VERIFIED (changelog, extraction). This is app-side action during user speech, not model filler.
- Realtime guide: "to wait for speech before starting inference, configure standby". VERIFIED (WebRTC guide, extraction). Standby is not explained further.

### Inferences
- The product's "listen while speaking" claim does not establish filler output. Any backchannel behaviour in ChatGPT voice is UNVERIFIED.

### Gaps
- No OpenAI source documents backchannel or filler output for any model.
- The v2 report's "Natural vocalised hesitation" attribution to OpenAI is unsupported (see reconciliation).

## Key question 5: echo handling guidance

### Takeaway
OpenAI's pages read give no echo guidance: no acoustic echo cancellation (AEC) text, no feedback warning, and no audio constraints in the browser examples. The one transport guidance is to prefer WebRTC for browser clients.

### Cited Findings
- Conversations guide, Realtime guide and WebRTC guide: no mention of echo, AEC, noise suppression or speaker feedback. VERIFIED absence, 2026-12-07.
- WebRTC example calls `getUserMedia({ audio: true })` with no echo, noise or gain constraints. VERIFIED (WebRTC guide, extraction).
- Microphone prerequisite: browser microphone permission, served over HTTPS or localhost; request mic access from a user action. VERIFIED (WebRTC guide).
- WebRTC recommended for GPT-Live "in browser, mobile, and server applications", no reasons given. VERIFIED (WebRTC guide).
- Realtime page: WebRTC recommended over WebSockets "for more consistent performance". VERIFIED (Realtime guide and WebRTC guide, extraction). No echo rationale.

### Inferences
- OpenAI relies on the client audio path for echo cancellation. Browser AEC would only apply if the app requests it. Inferred; no OpenAI statement.
- Any claim that OpenAI's WebRTC path uses "AEC3" is UNVERIFIED (not in any page read).

### Gaps
- No documented echo guidance, AEC requirement, or echo-triggered false barge-in mitigation.
- No published ducking or gain guidance for playback during user speech.

## Key question 6: published first-audio and latency figures

### Takeaway
OpenAI has published no millisecond first-audio or end-of-turn latency figure for Realtime API, gpt-realtime, GPT-Realtime-2 or GPT-Live in any page read. Third-party figures exist. The 1.12 s and 2.33 s gpt-realtime-2 numbers come from a secondary report whose OpenAI attribution is not explicit. An independent GPT-Live measurement reports numbers for the ChatGPT app, not the API.

### Cited Findings
- gpt-realtime launch (28 Aug 2025): single-model design "reduces latency"; no figure. VERIFIED in substance, [Introducing gpt-realtime](https://openai.com/index/introducing-gpt-realtime/). Other figures in the post are benchmarks and pricing, none on latency or VAD.
- Realtime guide: names "low first-audio latency" as a need; no figure. VERIFIED, [Realtime guide](https://developers.openai.com/api/docs/guides/realtime).
- The Batch (15 May 2026): gpt-realtime-2 time to first audio about 1.12 s at minimal reasoning and 2.33 s at high reasoning. VERIFIED as stated by The Batch (secondary). The article says OpenAI introduced the models; it does not explicitly attribute the latency figures to OpenAI and says they should be checked against OpenAI's announcement. Source: [The Batch](https://www.deeplearning.ai/the-batch/openai-challenges-speech-to-speech-leaders). The same article cites competitor figures (Step-Audio R1.1 Realtime 1.51 s; Grok Voice Think Fast 1.0 1.25 s) with no named source; SNIPPET only for Charon Hub's matching numbers.
- Agora (10 Jul 2026; testing 9 Jul 2026), third party and commercially interested: iPhone 13, ChatGPT app v1.2026.183, Plus account on GPT-Live-1, English only, prerecorded speech through an artificial mouth, timed from waveform recordings, n=30 per condition, one location. VERIFIED (opened), [Agora blog](https://prod.agora.io/en/blog/openai-didnt-publish-gpt-lives-latency-so-we-measured-it).
  - Agora reports: GPT-Live median about 1.1 s to acknowledge (summary figure); Advanced Voice P90 2,318 ms; GPT-Live median 205 ms faster than Advanced (Advanced median not stated; the 1.2 to 1.3 s is Agora-implied, an inference); GPT-Live σ 104 ms vs Advanced 489 ms; median added delay under 10% uplink loss GPT-Live +314 ms, Advanced +2,448 ms; GPT-Live about 498 ms slower to yield on barge-in (summary about 1.4 s); Standard Voice Mode about 5 s per turn.
  - Agora states OpenAI did not publish a latency figure at launch. VERIFIED.
  - Agora does not disclose VAD or turn settings; it says the decision policy contributes but gives no parameters.
- Changelog 28 Jul 2026: GPT-Live-Transcribe "for low-latency streaming transcription"; no figure. VERIFIED (changelog).
- Changelog 9 Oct 2026: sandbox prewarming reduces latency (body text, no figure). VERIFIED (changelog, extraction).
- Vercel AI Gateway model page for gpt-realtime-2 shows live metrics, but no latency figures in the retrieved text. SNIPPET only.

### Inferences
- The end-of-turn to response timing in a default server_vad config is governed by `silence_duration_ms` (500 ms) plus model time. No measured figure from OpenAI exists to confirm the total.
- The Agora figures measure the consumer app, so they are not evidence of API first-audio latency. UNVERIFIED for API.

### Gaps
- No official OpenAI first-audio figure for any model.
- No official end-of-turn-to-response latency figure.
- OpenAI attribution for the 1.12 s and 2.33 s figures is not confirmed. Check OpenAI's gpt-realtime-2 announcement or model spec before quoting.

## Key question 7: GPT-Live (the endpoint behind ChatGPT voice), turn-taking

### Takeaway
GPT-Live runs on a different API surface (`v1/live/sessions`) from the Realtime API (`v1/realtime`). Whether it exposes `turn_detection` is unresolved: OpenAI's launch wording (SNIPPET) says it natively supports turn detection, while third-party docs (SNIPPET) say it has no client turn-detection setting and synthesises turn ends after a silence timer. The GPT-Live guide returned 404 in this pass. Whether GPT-Live is the same product as "Advanced Voice" is still not confirmed.

### Cited Findings
- Changelog lists GPT-Live under `API: v1/live/sessions`, with GPT-Live-1 GA on 10 Sep 2026 ($0.05 per minute, billed per second), SIP outbound 2 Nov 2026, and standby 19 Nov 2026. VERIFIED (changelog, extraction).
- Realtime guide says full-duplex conversations go to "the GPT-Live guide for a separate delegated backend". VERIFIED (Realtime guide, extraction).
- WebRTC recommended for GPT-Live. VERIFIED (WebRTC guide).
- OpenAI launch post for GPT-Live-1 says the model is not turn-based but "natively supports turn detection". SNIPPET only, [OpenAI, introducing GPT-Live-1 in the API](https://openai.com/index/introducing-gpt-live-1-in-the-api/). Not opened.
- Pydantic AI docs: Live owns turn-taking; no manual turn control, interruption or truncation, and no turn-detection setting; the connection synthesises end of turn after `openai_live_turn_silence_ms` of silence, default 2000 ms per the docs. SNIPPET only, [Pydantic AI OpenAI Live docs](https://pydantic.dev/docs/ai/realtime/openai-live/). Not opened.
- LiteLLM: GPT-Live uses a different protocol from the Realtime API; a `/v1/realtime` client cannot use a GPT-Live model. SNIPPET only, [LiteLLM live sessions](https://docs.litellm.ai/docs/live_sessions).
- GPT-Live model page lists `v1/live/sessions` as supported and the Realtime route as not supported. SNIPPET only, [GPT-Live 1 model page](https://developers.openai.com/api/docs/models/gpt-live-1.md).
- Commentary (Bloggeek) argues OpenAI removed rather than improved turn detection in GPT-Live-1. SNIPPET, opinion only, [Bloggeek](https://bloggeek.me/gpt-live-full-duplex-voice-ai/).
- Live conversations guide exists at `developers.openai.com/api/docs/guides/live-conversations`. SNIPPET only; not opened.

### Inferences
- The two readings conflict. The launch-post wording and the third-party docs cannot both be right about client turn control. UNRESOLVED until the GPT-Live or live-conversations guide is read.
- The 19 Nov 2026 standby option is consistent with silence-driven turn handling, but that is inference.

### Gaps
- Official GPT-Live turn-detection parameters and defaults: not read.
- Whether GPT-Live is the product behind "Advanced Voice": not confirmed.

## Open items for next pass

1. Open `developers.openai.com/api/docs/guides/live-conversations` and the OpenAI GPT-Live-1 launch post. Settle whether GPT-Live exposes turn detection and the defaults.
2. Open the Realtime WebSocket guide (`developers.openai.com/api/docs/guides/realtime-websockets`) and confirm the truncation alignment wording.
3. Check the openai-agents-python Realtime source and the openai-realtime cookbook on GitHub for any turn_detection defaults or echo handling. Not checked.
4. Find OpenAI's own gpt-realtime-2 announcement to confirm or drop the 1.12 s and 2.33 s figures.
5. Re-fetch the ChatGPT Help Center voice FAQ to re-verify the "listen while speaking" and interruption statements.
6. Look for any published minimum barge-in duration or echo guidance. None found in pages read.

## Sources and dates

- [Realtime VAD guide](https://developers.openai.com/api/docs/guides/realtime-vad): undated; fetched 2026-12-07.
- [Realtime client events reference (session.update turn_detection)](https://developers.openai.com/api/reference/resources/realtime/client-events): undated; fetched 2026-12-07.
- [Realtime conversations guide](https://developers.openai.com/api/docs/guides/realtime-conversations): undated; fetched 2026-12-07.
- [Realtime guide](https://developers.openai.com/api/docs/guides/realtime): undated; fetched 2026-12-07.
- [Realtime WebRTC guide](https://developers.openai.com/api/docs/guides/realtime-webrtc): undated; fetched 2026-12-07.
- [OpenAI changelog](https://developers.openai.com/api/docs/changelog): undated page; latest entry 19 Nov 2026; fetched 2026-12-07.
- [Introducing gpt-realtime](https://openai.com/index/introducing-gpt-realtime/): 28 Aug 2025; fetched 2026-12-07.
- [Agora, OpenAI didn't publish GPT-Live's latency so we measured it](https://prod.agora.io/en/blog/openai-didnt-publish-gpt-lives-latency-so-we-measured-it): 10 Jul 2026 (third party); fetched 2026-12-07.
- [The Batch, OpenAI challenges speech-to-speech leaders](https://www.deeplearning.ai/the-batch/openai-challenges-speech-to-speech-leaders): 15 May 2026 (secondary); fetched 2026-12-07.
- SNIPPET only: [Java SDK SemanticVad javadoc](https://javadoc.io/static/com.openai/openai-java/4.7.2/com/openai/models/realtime/RealtimeSession.TurnDetection.SemanticVad.html); [Introducing GPT-Live-1 in the API](https://openai.com/index/introducing-gpt-live-1-in-the-api/); [Pydantic AI OpenAI Live](https://pydantic.dev/docs/ai/realtime/openai-live/); [LiteLLM live sessions](https://docs.litellm.ai/docs/live_sessions); [Bloggeek](https://bloggeek.me/gpt-live-full-duplex-voice-ai/); [GPT-Live 1 model page](https://developers.openai.com/api/docs/models/gpt-live-1.md); [Live conversations guide](https://developers.openai.com/api/docs/guides/live-conversations); [Vercel AI Gateway, gpt-realtime-2](https://vercel.com/ai-gateway/models/openai/gpt-realtime-2).
- Carried from earlier pass, not re-fetched: [OpenAI Help Center, ChatGPT voice](https://help.openai.com/en/articles/8400625-voice-mode-faq).
- Not available: [GPT-Live guide](https://developers.openai.com/api/docs/guides/gpt-live) returned 404.
