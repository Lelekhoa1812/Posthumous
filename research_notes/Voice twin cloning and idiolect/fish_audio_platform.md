# Fish Audio developer platform (as of 1 December 2026)

Scope: `https://api.fish.audio`, `https://docs.fish.audio`, `https://fish.audio` legal pages, official SDKs, and the Fish Audio S2 paper. Live API calls below are the coordinator’s checks on 1 December 2026. This researcher did not call the API and has no key.

Docs pages were fetched on 1 December 2026. Consumer Terms of Use are dated 18 August 2024 and the Privacy Policy is dated 28 August 2024. Those legal pages are older than the 2026 API docs. The Customer Agreement is dated 10 August 2026 and applies to enterprise orders, not to a self-serve API key by itself.

# TTS request schema

### Takeaway

`POST https://api.fish.audio/v1/tts` takes one body schema for JSON and MessagePack. The model is an HTTP header, not a body field. `s2.1-pro-free` is documented as the same model as `s2.1-pro`, including bracket control tags and multi-speaker, with no separate field list. Omitting the header falls back to paid `s2.1-pro`.

### Cited Findings

- Endpoint accepts only `application/json` and `application/msgpack`. Docs say to create a model first “for best results” and to use MessagePack “to upload audio clips directly, without pre-uploading.” — [Text to Speech](https://docs.fish.audio/api-reference/endpoint/openapi-v1/text-to-speech)
- Header `model` is optional. “Use `s2.1-pro-free` for the free developer tier. If omitted or set to an unrecognized value, the request falls back to `s2.1-pro`.” Default `s2.1-pro`. Enum: `s1`, `s2-pro`, `s2.1-pro`, `s2.1-pro-free`, `drama-3`, `s3-pro`. Auth is `BearerAuth`. — [Text to Speech](https://docs.fish.audio/api-reference/endpoint/openapi-v1/text-to-speech)
- Success is HTTP 200 with `Transfer-Encoding: chunked`. The body is audio bytes, not JSON. Documented error bodies on this endpoint are JSON `{status, message, reason?}` for 401, 402, and 503. — [Text to Speech](https://docs.fish.audio/api-reference/endpoint/openapi-v1/text-to-speech)
- Only `text` is required. Schema description: single-speaker on all compatible models. Multi-speaker “is available with the S2 family (`s2-pro`, `s2.1-pro`, `s2.1-pro-free`) and `drama-3`, not `s1`.” Speaker turns use `<|speaker:0|>` in `text` plus `reference_id` as an array of ids. Zero-shot multi-speaker uses a 2D `references` array. — [Text to Speech](https://docs.fish.audio/api-reference/endpoint/openapi-v1/text-to-speech)
- Published `TTSRequest` fields, defaults, and ranges (quoted from the OpenAPI schema on that page):
  - `text` (string): “Text to convert to speech.” Required. No max length in the schema.
  - `temperature` (number): default `0.7`, minimum `0`, maximum `1`. “Controls expressiveness. Higher is more varied, lower is more consistent.”
  - `top_p` (number): default `0.7`, minimum `0`, maximum `1`. “Controls diversity via nucleus sampling.”
  - `references`: array of `ReferenceAudio`, or array of arrays, or null. “Inline voice references for zero-shot cloning. Requires MessagePack (not JSON).”
  - `reference_id`: string, or array of strings, or null. Default `null`. “Voice model ID(s) from Fish Audio library or your custom models.”
  - `prosody`: `ProsodyControl` or null. Default `null`.
  - `chunk_length` (integer): default `300`, minimum `100`, maximum `300`. “Text segment size for processing.”
  - `normalize` (boolean): default `true`. “Rewrites numbers, dates, units and symbols as spoken words before synthesis.” Uses `language` when set, otherwise detects each chunk. A tag with no normalization rules “skips normalization instead of failing.”
  - `language` (string or null): default `null`, `maxLength` 35, pattern `^[A-Za-z0-9_-]*$`. “BCP-47 language tag of the text, for example `en`, `es-MX` or `zh-CN`.” “It is not passed to the speech model and does not change the voice, accent or audio quality.” Omit, or send `auto` or `""`, to detect per chunk. “For text that mixes languages, leave it unset.”
  - `format` (string): default `mp3`. Enum `wav`, `pcm`, `mp3`, `opus`.
  - `sample_rate` (integer or null): default `null`. “When null, uses the format's default (44100 Hz for most formats, 48000 Hz for opus).”
  - `mp3_bitrate` (integer): default `128`. Enum `64`, `128`, `192`. “Only applies when format is mp3.”
  - `opus_bitrate` (integer): default `-1000`. Enum `-1000`, `24000`, `32000`, `48000`, `64000`. “-1000 for automatic. Only applies when format is opus.”
  - `latency` (string): default `balanced`. Enum `low`, `normal`, `balanced`. “normal: best quality, balanced: reduced latency, low: lowest latency.”
  - `max_new_tokens` (integer): default `1024`. “Maximum audio tokens to generate per text chunk.” No min or max in the schema.
  - `repetition_penalty` (number): default `1.2`. “Penalty for repeating audio patterns. Values above 1.0 reduce repetition.” No min or max in the schema.
  - `min_chunk_length` (integer): default `50`, minimum `0`, maximum `100`. “Minimum characters before splitting into a new chunk.”
  - `condition_on_previous_chunks` (boolean): default `true`. “Use previous audio as context for voice consistency.”
  - `early_stop_threshold` (number): default `1`, minimum `0`, maximum `1`. “Early stopping threshold for batch processing.”
  - `features` (array of strings): default `[]`. “Use ["quality-guard"] to enable the quality guard for this synthesis request. Feature availability is determined by the inference backend.”
  - `pronunciation_dictionary`: up to 3 platform refs `{id, version}` or up to 3 inline dictionaries, or null. The two forms “are mutually exclusive.” “Missing or unresolvable references are silently dropped.” Alias replacements change billed text length. Phoneme rules do not. “nested arrays are not representable in `multipart/form-data`.” — [Text to Speech](https://docs.fish.audio/api-reference/endpoint/openapi-v1/text-to-speech)
- `ReferenceAudio` requires `audio` and `text`. `audio` is `format: binary`, “Raw audio bytes.” “Supported formats: WAV, MP3, FLAC. For best results, use 10-30 seconds of clear speech.” `text` is “The exact transcript of what is spoken in the audio sample.” — [Text to Speech](https://docs.fish.audio/api-reference/endpoint/openapi-v1/text-to-speech)
- `ProsodyControl`: `speed` default `1`, “Valid range: 0.5 to 2.0.” `volume` default `0`, “Volume adjustment in decibels (dB).” No numeric min or max. `normalize_loudness` default `true`. “Applies to the S2 family (`s2-pro`, `s2.1-pro`, `s2.1-pro-free`); on `s1` it is accepted but has no effect.” — [Text to Speech](https://docs.fish.audio/api-reference/endpoint/openapi-v1/text-to-speech)
- Audio format notes on the same page: WAV/PCM sample rates 8, 16, 24, 32, 44.1 kHz, default 44.1 kHz, “16-bit, mono.” MP3 rates 32 and 44.1 kHz, default 44.1 kHz mono, bitrates 64, 128 (default), 192 kbps. Opus “Sample Rate: 48kHz” only, mono, bitrates “-1000 (auto), 24kbps, 32kbps (default), 48kbps, 64kbps.” The prose says Opus bitrate default 32 kbps. The schema default is `-1000`. — [Text to Speech](https://docs.fish.audio/api-reference/endpoint/openapi-v1/text-to-speech)
- The curl sample on the same page sends `"latency": "normal"` while the schema default is `balanced`. — [Text to Speech](https://docs.fish.audio/api-reference/endpoint/openapi-v1/text-to-speech)
- Product copy: `s2.1-pro` is “recommended for production, with improved quality, latency, and throughput over S2-Pro.” `s2.1-pro-free` is “the same model at $0 for testing, prototyping, development, and smaller businesses, without TTFA or DPA guarantees.” `s1` “is deprecated and will be retired on December 31, 2026. After that date, requests that specify `s1` are served by `s2.1-pro`.” Python SDK `fish-audio-sdk` 1.4.0 and later defaults to `s2.1-pro`. JavaScript SDK `fish-audio` 0.2.0 and later defaults to `s2.1-pro`. — [Text to Speech feature](https://docs.fish.audio/features/text-to-speech)
- Models overview: `s2.1-pro-free` has “Same model quality and language coverage as `s2.1-pro`,” “Free to use under fair-use limits,” “No TTFA or DPA guarantees.” `s2.1-pro` has “Natural language control with `[bracket]` syntax, not limited to a fixed set (e.g., `[whispers sweetly]`, `[laughing nervously]`),” multi-speaker, and “83 languages.” — [Models Overview](https://docs.fish.audio/developer-guide/models-pricing/models-overview)
- “S2.1-Pro and S2-Pro treat `[bracket]` tags as standard text rather than dedicated control tokens.” “You can use any descriptive expression.” Listed examples: `[whisper] [laugh] [emphasis] [sigh] [gasp] [pause] [angry] [excited] [sad] [surprised] [inhale] [exhale]`. “S2 cues can be placed anywhere in your text.” Example: `"I can't believe it [gasp] you actually did it [laugh]"`. “S1 supports 64+ emotional expressions using `(parenthesis)` syntax. S2 does not interpret these tags.” — [Models Overview](https://docs.fish.audio/developer-guide/models-pricing/models-overview)
- Emotion page: “Add emotional or stylistic cues in square brackets.” Examples `[happy]`, `[sad]`, `[excited]`. “The S2 TTS models will interpret these markers.” It lists 24 “basic” and further “advanced” tags such as `[empathetic]`, `[nostalgic]`, plus paralinguistic cues. The page says it “shows S2 usage with `[bracket]` cues” and tells S1 users to use parentheses. — [Emotion Control](https://docs.fish.audio/developer-guide/core-features/emotions)
- S2 marketing page: tags are “free-form textual descriptions,” “Over 15,000 unique tags are supported,” examples `[pause]`, `[emphasis]`, `[laughing]`, `[excited]`, `[whisper]`, `[singing]`, `[whisper in small voice]`, `[professional broadcast tone]`, `[pitch up]`. — [Fish Audio S2](https://fish.audio/s2/)
- Changelog, 23 June 2026: S2.1 Pro “Supports 83 languages on one model, with the same `[bracket]` natural-language control and multi-speaker dialogue as S2.” — [Changelog](https://docs.fish.audio/developer-guide/getting-started/changelog)
- “Language detection is automatic - simply provide text in your target language.” S1’s 13 languages are listed as English, Chinese, Japanese, German, French, Spanish, Korean, Arabic, Russian, Dutch, Italian, Polish, Portuguese. Vietnamese is not in that S1 list. — [Models Overview](https://docs.fish.audio/developer-guide/models-pricing/models-overview)
- Pronunciation items: `type` is `phoneme` (default) or `alias`. The engine wraps phoneme values with `<|phoneme_start|>` and `<|phoneme_end|>`. “Requests whose key or value contain either phoneme marker are rejected.” Alias values “must not contain `<|` or `|>`.” Alias keys must not contain `<`, `>`, `(`, `)`, `[`, or `]`. — [Text to Speech](https://docs.fish.audio/api-reference/endpoint/openapi-v1/text-to-speech)
- Coordinator, 1 December 2026, $0 API-credit account: `POST /v1/tts` with header `model: s2.1-pro-free` and `reference_id` returned audio (Vietnamese about 2.0 s, English about 1.1 s). Headers `s2.1-pro` and `s1` returned 402. One-shot JSON `references: [{audio: base64, text}]` returned 400 `Reference Audio is not valid`. — coordinator live check (not a published page)

### Inferences

- A raw adapter that wants the free model must send `model: s2.1-pro-free` on every call. A missing or unknown header is billed and served as paid `s2.1-pro`, which 402s on a $0 balance.
- Docs do not publish a field that `s2.1-pro-free` ignores. They say it is the same model. `normalize_loudness` and multi-speaker name `s2.1-pro-free` explicitly. Bracket tags are specified for S2.1-Pro, and the free id is “the same model,” so the tags are the documented control syntax for that id. Parenthesis tags are the S1 syntax and “S2 does not interpret” them.
- `language` must not be used to force a Vietnamese accent. It only changes text normalization and word timestamps.
- Set `latency` explicitly. The schema default (`balanced`) and the quality guidance (`normal` = best quality) disagree.
- Opus bitrate prose and schema disagree (`32kbps` vs `-1000`). Send the enum value you want.

### Gaps

- No published max length for `text`, and no min or max for `volume`, `max_new_tokens`, or `repetition_penalty`.
- No live check in this pass that `s2.1-pro-free` actually speaks `[laugh]` or `[sad]`. The claim is from product docs, not from an audio test.
- `s3-pro` is in the header enum. No pricing row or behaviour page for it was found.
- No statement of which `sample_rate` values are rejected versus resampled when they fall outside the prose lists.
- `features: ["quality-guard"]` has no further spec of what the guard changes.

# One-shot references and MessagePack

### Takeaway

JSON base64 is the wrong wire type. `references[].audio` is raw bytes and “Requires MessagePack (not JSON).” That matches the coordinator’s 400 `Reference Audio is not valid`.

### Cited Findings

- “Inline voice references for zero-shot cloning. Requires MessagePack (not JSON).” `audio` is `format: binary`, “Raw audio bytes of the voice sample.” — [Text to Speech](https://docs.fish.audio/api-reference/endpoint/openapi-v1/text-to-speech)
- “This endpoint only accepts `application/json` and `application/msgpack`.” “To upload audio clips directly, without pre-uploading, serialize the request body with MessagePack as per the instructions.” — [Text to Speech](https://docs.fish.audio/api-reference/endpoint/openapi-v1/text-to-speech)
- Feature page: “`POST /v1/tts` also accepts a MessagePack body (`Content-Type: application/msgpack`)… Use it to send binary reference audio in the request without base64 overhead.” “JSON and MessagePack accept the same fields.” The Python example packs a dict with `ormsgpack.packb` and does not base64 the audio. Instant clone passes `ReferenceAudio(audio=f.read(), text=...)`, that is file bytes. “Best with a clean 10–30s sample.” — [Text to Speech feature](https://docs.fish.audio/features/text-to-speech)
- JavaScript SDK types `audio` as `File`. “At runtime the SDK also accepts a `Blob`, but TypeScript rejects one, so wrap a `Blob` or a `Buffer` in a `File`.” A commit on 4 November 2025 is titled “fix tts convert serializes to msgpack for referenceaudio files.” Package depends on `@msgpack/msgpack` `^3.1.2`. — [JavaScript SDK Reference](https://docs.fish.audio/api-reference/sdk/javascript/api-reference); [npm fish-audio](https://www.npmjs.com/package/fish-audio); [commit 8078cc2](https://github.com/fishaudio/fish-audio-typescript/commits/v0.0.3/)
- A third-party client (Composite Voice, not Fish) states that inline reference audio “needs binary encoding” and encodes `{ audio: Uint8Array, text }` with `@msgpack/msgpack`. Treat this as a secondary description of the same rule, not as Fish’s spec. — [Composite Voice FishAudioTTS](https://composite-voice.com/docs/guides/tts/fishaudio-tts/)
- Coordinator, 1 December 2026: JSON body `references:[{audio: base64, text}]` returned 400 `Reference Audio is not valid`. — coordinator live check

### Inferences

- A raw TypeScript adapter should `encode()` a structure whose `references[].audio` is a `Uint8Array` of the file bytes (MessagePack bin), set `Content-Type: application/msgpack`, and send the `model` header. Do not put a base64 string in JSON.
- JSON remains valid when the body has `text` and `reference_id` and no inline audio. The official curl samples for `reference_id` use `application/json`.
- The official docs do not name the MessagePack type code (bin 8/16/32). `@msgpack/msgpack` and `ormsgpack` both encode a byte array as a bin type. That is what the SDKs rely on. A string, even a base64 string, inside MessagePack would still be the wrong type.

### Gaps

- The Fish TypeScript source file that performs the encode was not retrieved (a guessed raw URL 404’d). The bin-type claim is from the OpenAPI `format: binary`, the SDK’s `File` input, and the dependency on `@msgpack/msgpack`, not from a quoted encode() call in the Fish repo.
- No official example shows the exact MessagePack bytes for a `references` payload.
- No test here of MessagePack with base64-as-string, or of extra fields such as a filename next to `audio`.

# WebSocket streaming TTS

### Takeaway

Stream at `wss://api.fish.audio/v1/tts/live`. Every frame is MessagePack. The client sends `start`, then `text`, optional `flush`, then `stop`. The server sends `audio` chunks and one `finish`. There is no `close` event.

### Cited Findings

- “Real-time text-to-speech streaming via WebSocket” with “MessagePack serialization.” Server `wss://api.fish.audio`, address `/v1/tts/live`. — [WebSocket TTS Streaming](https://docs.fish.audio/api-reference/endpoint/websocket/tts-live)
- Auth: “`Authorization: Bearer <api_key>` - Required.” Optional header “`model: <model_name>`.” “Falls back to `s2.1-pro` when omitted or unrecognized.” — [WebSocket TTS Streaming](https://docs.fish.audio/api-reference/endpoint/websocket/tts-live)
- “The `request` payload inside `StartEvent` uses the same parameters as the HTTP Text to Speech API.” “In WebSocket mode, `request.text` is typically empty in `StartEvent`, and the text content is sent through subsequent `TextEvent` messages.” — [WebSocket TTS Streaming](https://docs.fish.audio/api-reference/endpoint/websocket/tts-live)
- Client sequence, all `contentType: application/msgpack`:
  1. `StartEvent`: `{ "event": "start", "request": { ... } }`. Example request uses `"text": ""`, `"format": "mp3"`, `"chunk_length": 300`, `"reference_id"`, `"latency": "normal"`.
  2. `TextEvent`: `{ "event": "text", "text": "..." }`. “The server will buffer and synthesize text according to the chunk_length parameter from StartEvent.”
  3. `FlushEvent`: `{ "event": "flush" }`. “Forces immediate synthesis of all buffered text.”
  4. End event is named CloseEvent in the spec id, but the const is `stop`: `{ "event": "stop" }`. Description: “Event type identifier (note 'stop', not 'close').” “After sending this event, the server will finish synthesizing any remaining buffered text and send a FinishEvent before closing the connection.” — [WebSocket TTS Streaming](https://docs.fish.audio/api-reference/endpoint/websocket/tts-live)
- Server messages, also MessagePack:
  - `{ "event": "audio", "audio": "<binary audio data>" }`. “Audio bytes in the format specified in StartEvent (mp3, wav, pcm, or opus).” “Concatenate all chunks to get the complete audio.”
  - `{ "event": "finish", "reason": "stop" | "error" }`. `stop` is normal completion. `error` means “an error occurred.” “The WebSocket connection will close after this event.”
  - “Clients should ignore unknown events.” — [WebSocket TTS Streaming](https://docs.fish.audio/api-reference/endpoint/websocket/tts-live)
- JavaScript SDK: `textToSpeech.convertRealtime(request, textStream, backend?)` with `request.text` set to `""`. “The WebSocket methods … run in Node.js only: browsers cannot set the `Authorization` header on a WebSocket.” Events include `OPEN`, `AUDIO_CHUNK` (Uint8Array or Buffer), `ERROR`, `CLOSE`. Default backend `"s2.1-pro"`. — [JavaScript SDK Reference](https://docs.fish.audio/api-reference/sdk/javascript/api-reference); [fish-audio-typescript README](https://github.com/fishaudio/fish-audio-typescript)
- Latency claims that are actually published:
  - Models overview, for previous model `s2-pro`: “100ms time-to-first-audio.” — [Models Overview](https://docs.fish.audio/developer-guide/models-pricing/models-overview)
  - S2 technical report: “the system achieves a time-to-first-audio (TTFA) as low as 100 ms in the production serving environment.” Same paper: prefix-cache hit rate “86.4% on average and over 90% at peak” when the same reference is reused. — [Fish Audio S2, arXiv:2603.08823v2](https://arxiv.org/html/2603.08823v2)
  - `s2.1-pro` is described as improved latency over S2-Pro, with TTFA and DPA guarantees. `s2.1-pro-free` has “No TTFA or DPA guarantees” and “No latency guarantee: Best-effort, not contractual.” No millisecond figure for S2.1 was found. — [Models Overview](https://docs.fish.audio/developer-guide/models-pricing/models-overview); [S2.1 Pro free blog](https://fish.audio/blog/s2-1-pro-free-api/)
- HTTP streaming is separate from the socket. `POST /v1/tts` already returns chunked audio. A MessagePack HTTP body is “faster to serialize than JSON for large reference audio.” — [Realtime Streaming](https://docs.fish.audio/features/realtime-streaming)

### Inferences

- A browser client cannot call this socket directly, because the browser WebSocket API cannot set `Authorization`. Use a server proxy or the HTTP endpoint.
- Reuse a saved `reference_id` rather than inline audio if latency matters. The S2 paper’s 100 ms figure assumes production serving and a cached reference prefix. It is not a promise for `s2.1-pro-free`.
- The adapter must encode each frame with MessagePack, including `{event:"stop"}`. Sending JSON frames, or an event named `close`, is not the documented protocol.

### Gaps

- No published socket close code, error frame schema, or ping interval.
- No statement that `s2.1-pro-free` is allowed on the socket, beyond the shared model header and the same `request` object. Not live-tested here.
- The 100 ms TTFA is for S2 production serving in the paper and for `s2-pro` in the overview. It is not stated for `s2.1-pro` or `s2.1-pro-free`.
- A second socket, “WebSocket TTS with Timestamps,” exists in the docs nav and was not read. — nav on [Errors](https://docs.fish.audio/api-reference/errors)

# Model (voice) API

### Takeaway

Create a reusable voice with `POST /model` as multipart, `type=tts`, `train_mode=fast`, and one to 20 audio files. The API visibility contract says `public` is downgraded to `private`. `fast` is “instantly available.” Deleting the model is documented, but no page says the stored samples are deleted.

### Cited Findings

- `POST https://api.fish.audio/model`. “Since this endpoint uploads files, use `multipart/form-data`.” “Let your HTTP client set the multipart `Content-Type` boundary automatically.” The same field list is also published for JSON, urlencoded, and MessagePack. — [Create Model](https://docs.fish.audio/api-reference/endpoint/model/create-model)
- Required: `type` (const `tts`), `title`, `train_mode` (const `fast`), `voices`. `train_mode` description: “for TTS model, fast means model instantly available after creation.” — [Create Model](https://docs.fish.audio/api-reference/endpoint/model/create-model)
- `visibility` default `private`. Enum `public`, `unlist`, `private`. “Public requests are downgraded to private; use the web publish flow to publish publicly. Unlist allows anyone with the link to access, while private is visible only to the creator.” — [Create Model](https://docs.fish.audio/api-reference/endpoint/model/create-model)
- The feature page conflicts with that OpenAPI sentence. It says: “Set `unlist` for a shareable link, or `public` to publish to the Voice Library.” — [Voice Cloning](https://docs.fish.audio/features/voice-cloning)
- `voices`: one file, or an array, `minItems: 1`, `maxItems: 20`, each `format: binary`. “Upload voices files that will be used to tune the model.” — [Create Model](https://docs.fish.audio/api-reference/endpoint/model/create-model)
- `texts`: string, array of strings `maxItems: 20`, or null. Default null. “Texts corresponding to the voices, if unspecified, ASR will be performed on the voices.” — [Create Model](https://docs.fish.audio/api-reference/endpoint/model/create-model)
- `enhance_audio_quality` boolean, default `true`, description “Enhance audio quality.” Feature page: it “removes background noise and normalizes levels before training.” “If your audio is already clean and studio-grade, turning it off avoids any extra processing.” — [Create Model](https://docs.fish.audio/api-reference/endpoint/model/create-model); [Voice Cloning](https://docs.fish.audio/features/voice-cloning)
- `generate_sample` boolean, default `false`, description “Generate default text.” — [Create Model](https://docs.fish.audio/api-reference/endpoint/model/create-model)
- `tags`: array of strings, a string, or null. “Model tags.” `description` string or null. `cover_image` binary or null. “this is required if the model is public.” `voice_design_signatures`: signatures from `POST /v1/voice-design`, “one per voice in the same order.” “When every uploaded voice verifies, the model is stamped source=voice_design; an invalid signature rejects the request.” — [Create Model](https://docs.fish.audio/api-reference/endpoint/model/create-model)
- Create response is 201 JSON. Required fields include `_id`, `type`, `title`, `state`, `tags`, `created_at`, `updated_at`, `visibility`, counts, and `author`. `state` enum: `created`, `training`, `trained`, `failed`. Response `train_mode` enum is `fast` or `full`, schema default `full`. That default is on the response object. The request field is const `fast` only. — [Create Model](https://docs.fish.audio/api-reference/endpoint/model/create-model)
- Also on the model object: `languages` (string array, default `[]`), `samples` (array of `{title, text, task_id, audio}`), `lock_visibility` (boolean, default false), `dmca_taken_down` (boolean or null), `takedown_category` enum `dmca` or `policy` or null, `default_text`, `source`, `licensed`, PVC fields (`pvc_release_state` `released` or `retiring`, notice months, released and retire timestamps), and `quality` with per-file `filename`, `duration_ms`, `language` (default `"unknown"`), `quality` number map, `quality_passed`, `quality_reason`. — [Create Model](https://docs.fish.audio/api-reference/endpoint/model/create-model)
- Feature page sample rules: “Samples can be `.wav`, `.mp3`, `.m4a`, or `.opus`. Aim for at least 10 seconds per clip; a minute or two of clear, single-speaker speech improves fidelity.” “A short clip works for a quick clone.” “Avoid background music, reverb, and overlapping voices.” “You can also supply the matching transcripts as `texts`.” “With `train_mode="fast"` (the default) the voice is usable almost immediately, so most clones return already `trained`.” — [Voice Cloning](https://docs.fish.audio/features/voice-cloning)
- Best-practices page: “Use at least 10 seconds.” “Record 2-3 clips of 15-20 seconds.” If robotic, “Try recording for longer, 30-60 seconds.” Permission box: “Your own voice,” “Someone who gave you written permission,” “Never use voices from the internet without permission,” “Never use celebrity or public figure voices without permission.” — [Voice Cloning Best Practices](https://docs.fish.audio/developer-guide/best-practices/voice-cloning)
- Zero-shot reference formats on the TTS schema are “WAV, MP3, FLAC,” 10–30 seconds. That list is not the same as the persistent-clone list (wav, mp3, m4a, opus). — [Text to Speech](https://docs.fish.audio/api-reference/endpoint/openapi-v1/text-to-speech); [Voice Cloning](https://docs.fish.audio/features/voice-cloning)
- Professional Voice Clone is a separate web flow, not the API fast clone. It needs “at least 10 minutes of clean audio,” a paid plan, ownership verification by reading a prompt, or a proxy upload of proof (PDF, JPG, or PNG, up to 10 MB). The user must tick “I confirm I have permission to create and share this voice model.” — [Professional Voice Clone](https://docs.fish.audio/overview/platform/create-voice/professional-voice-clone)
- List: `GET /model` with `page_size` default 10, max 100, min 1; `page_number` default 1; `title`; `tag`; `self` default false (“If True, return models owned by the active workspace”); `author_id` ignored if `self` is true; `visibility` “ignored unless self is True.” — [List Models](https://docs.fish.audio/api-reference/endpoint/model/list-models)
- Get, update, delete from the feature page: `GET /model/{id}`, `PATCH /model/{id}` with JSON such as `{ "title", "visibility" }`, `DELETE /model/{id}`. “Update metadata (only the fields you pass change).” — [Manage Voices](https://docs.fish.audio/features/manage-voices)
- Delete OpenAPI: `DELETE /model/{id}` documents response `200` “Request fulfilled, document follows,” plus 401 and 503 JSON `{status, message, reason?}`. No response body schema is shown. The page does not mention samples, bytes, or retention. — [Delete Model](https://docs.fish.audio/api-reference/endpoint/model/delete-model)
- Errors page: 403 means “Not permitted for this key/resource.” “Check the key’s scope and the resource owner.” 404 means “Model or voice not found.” — [Errors](https://docs.fish.audio/api-reference/errors)
- Coordinator, 1 December 2026, $0 account: `POST /model` multipart `type=tts`, `title`, `visibility=private`, `train_mode=fast`, `voices` file, `texts` returned 201 with `state=trained` immediately. `languages` auto-detected `['vi']`. `DELETE /model/{id}` returned 204. A later GET returned 404. — coordinator live check

### Inferences

- For a memorial voice, create with `visibility=private` and pass `texts` yourself. If `texts` is omitted, Fish runs ASR on the samples. The coordinator’s Vietnamese ASR check returned the wrong language, so automatic transcripts are a bad alignment source for Vietnamese.
- Treat the OpenAPI sentence as the API contract for visibility: a `public` create is downgraded to `private`. The feature page that says you can set `public` from the API disagrees. Publishing is the web flow.
- `unlist` is the documented way for “anyone with the link” to access a model. `private` is “visible only to the creator.” 403 is defined as not permitted for the resource owner. Together, that is the closest official answer to cross-account `reference_id`: another account’s key should not be allowed to use a private model. This was not live-tested.
- Response `samples` are generated preview objects (`title`, `text`, `task_id`, `audio`), not the raw upload list. `quality.audios` is the per-file analysis. Neither object is described as deleted when the model is deleted.
- The coordinator’s 204 versus the documented 200 are both success with no documented body. An adapter should accept 200 and 204.

### Gaps

- No published max file size, max duration, or sample-rate rule for `voices`. Only max 20 files, the format list, and the duration guidance above.
- No statement of what happens if `texts` length does not equal `voices` length.
- No page says `DELETE /model/{id}` deletes stored audio bytes, backups, or logs. See the legal section for the general retention clauses.
- Full `PATCH /model/{id}` schema was not fetched. Only `title` and `visibility` were seen in the manage-voices example.
- No live test that a second account’s key can or cannot call TTS with a private `reference_id`.
- `train_mode=full` appears only as a response enum. The create request schema does not accept it (`const: fast`). What `full` still means in 2026 was not found.
- Whether `cover_image` is still required after public creates are downgraded was not found.

# ASR API

### Takeaway

`POST /v1/asr` is a paid transcription endpoint. A `language` hint does not force the language. Vietnamese is not named as a supported ASR language. The coordinator’s `language=vi` call on Vietnamese audio returned Cantonese Chinese text.

### Cited Findings

- `POST https://api.fish.audio/v1/asr`. “Send the audio as `multipart/form-data` (a file upload) or `application/msgpack`. Base64-encoded audio in a JSON body is not supported.” The model is an HTTP header. “a `model` field in the request body is ignored.” — [Speech to Text](https://docs.fish.audio/api-reference/endpoint/openapi-v1/speech-to-text)
- Header values: `transcribe-1-pro` is recommended, “Recordings up to 60 minutes,” speaker markers, speaker turns, “emotion and vocal-event cues.” `transcribe-1` is “General transcription of short recordings. Used when the `model` header is missing or not an exact match.” A non-exact header “is served and billed as `transcribe-1`, and no error is returned.” — [Speech to Text](https://docs.fish.audio/api-reference/endpoint/openapi-v1/speech-to-text)
- Request fields named on that page: `audio`; `language` optional, “Unset” by default, “Optional language hint, as a lowercase ISO 639-1 code such as `en`, `zh`, or `ja`.” “The language is detected automatically either way.” “a hint does not force the transcript into that language.” `ignore_timestamps` default `true`. Set `false` for word-level `segments` and `speaker_turns`. `diarize` default `auto`. Also documented for Pro: other fields that “apply to `transcribe-1-pro`” only. The fetched page names `ignore_timestamps` and `diarize` in the field table. — [Speech to Text](https://docs.fish.audio/api-reference/endpoint/openapi-v1/speech-to-text)
- Multipart boolean trap: “Any value other than `true` (case-insensitive), including `1` or an empty value, is read as `false` and turns timestamps on.” MessagePack must send a real boolean. A string or `nil` returns 400. — [Speech to Text](https://docs.fish.audio/api-reference/endpoint/openapi-v1/speech-to-text)
- Response fields: `text`; `duration`; `segments` as `{text, start, end}` in seconds, empty when timestamps are off; `speaker_turns` when timestamps are on and `diarize` is not false; `language` “The detected language's English name, such as `English` or `Chinese`”; `language_code` “Two-letter ISO 639-1”; `request_id` on Pro. “Responses report one language.” “If the language cannot be determined and you sent a `language` hint, this reports your hint.” — [Speech to Text](https://docs.fish.audio/api-reference/endpoint/openapi-v1/speech-to-text)
- Limits: Pro audio length “up to 60 minutes.” Longer audio returns 400 code `audio_too_long`. Too-large requests return 413. “An hour of 128 kbps MP3 is about 55 MiB.” `transcribe-1` “accepts up to 50 MiB per request; keep MP3 and Opus files under 25 MiB.” It can 503 “if it exceeds the processing-time limit.” “Not supported: AIFF, CAF, WMA, AMR, AC-3, and raw (headerless) PCM. These return 400.” — [Speech to Text](https://docs.fish.audio/api-reference/endpoint/openapi-v1/speech-to-text)
- Pro error JSON is `{status, message, code, request_id}`. “Branch on `code`, not on `message`.” Platform errors (auth, credit, concurrency) are `{status, message}` only, before the model runs. Documented codes include 400 `invalid_audio`, 402 with no code (“Insufficient API credit”), 415 `unsupported_media_type`, 500 `internal_error`. “Requests that return an error response are not billed.” — [Speech to Text](https://docs.fish.audio/api-reference/endpoint/openapi-v1/speech-to-text)
- Price: `transcribe-1-pro` and `transcribe-1` are each “$0.36 / audio hour.” `transcribe-stream-1` is “$0.36 / session hour” and is labelled “Realtime ASR, Preview.” File billing: duration of audio processed, “rounded up to the nearest second,” “including silence,” once per successful request. — [Pricing & Rate Limits](https://docs.fish.audio/developer-guide/models-pricing/pricing-and-rate-limits)
- Each `/v1/asr` request “holds one slot until its response is returned, which for long `transcribe-1-pro` recordings can be several minutes.” — [Pricing & Rate Limits](https://docs.fish.audio/developer-guide/models-pricing/pricing-and-rate-limits)
- JavaScript `STTRequest` fields listed by the SDK page: `audio`, `model?`, `language?`, `ignore_timestamps?`. — [JavaScript SDK Reference](https://docs.fish.audio/api-reference/sdk/javascript/api-reference)
- Coordinator, 1 December 2026: `POST /v1/asr` returned 402 on a $0 account. On a $1 account with `language=vi`, Vietnamese audio was transcribed as Cantonese Chinese text. — coordinator live check
- No Fish doc page found in this pass lists Vietnamese (`vi`) among ASR languages. The only ISO examples in the field description are `en`, `zh`, and `ja`. — [Speech to Text](https://docs.fish.audio/api-reference/endpoint/openapi-v1/speech-to-text)

### Inferences

- Do not use Fish ASR to build the transcript for a Vietnamese voice clone. The hint does not force `vi`, and the live check produced Cantonese. Pass a human transcript as `texts` on `POST /model`.
- A $0 account cannot call ASR. Creating a model without `texts` may still trigger server-side ASR. That path was not priced in the docs that were read. The create page only says “ASR will be performed.”

### Gaps

- No official supported-language list for ASR, and no Fish issue or doc that names the Vietnamese-to-Cantonese failure. The failure is one live observation.
- The full Pro-only field list (beyond `language`, `ignore_timestamps`, `diarize`) was truncated in the fetch. Do not invent the other names.
- Whether create-model’s internal ASR is billed, and which model it uses, was not found.
- Realtime ASR WebSocket (`transcribe-stream-1`) was not read.

# Rate limits, concurrency, and errors

### Takeaway

Limits are concurrent requests per account, shared by every API key, not a per-model QPS cap. A 429 has no `Retry-After`. Pay-as-you-go allows 5 in flight. TTS and ASR share that pool.

### Cited Findings

- Plans and concurrency: Pay as you go $0 and 5 requests. Starter $20 and 10. Growth $100 and 15. Scale $500 and 50. Enterprise custom. “A plan's monthly fee becomes subscription credit of the same amount, which is used before your API credit and stays valid for its billing period and the next two.” “Topping up adds API credit but does not raise your concurrency limit.” “If your account already has a higher limit, you keep it.” — [Pricing & Rate Limits](https://docs.fish.audio/developer-guide/models-pricing/pricing-and-rate-limits)
- “Speech-to-text requests count against the same concurrency limit as your other API requests, shared by all API keys on your account.” “When you are at the limit, the native API, including `POST /v1/asr`, returns 429 without a `Retry-After` header. Retry with exponential backoff.” — [Pricing & Rate Limits](https://docs.fish.audio/developer-guide/models-pricing/pricing-and-rate-limits)
- Planning formula only, “not guarantees”: `QPS ~= concurrency / average_request_duration_seconds`. Example at 5 concurrency: about 150 QPM if a call holds a slot for 2 seconds, about 75 QPM at 4 seconds, about 25 QPM at 12 seconds, about 5 QPM at 60 seconds. “For WebSocket streaming, measure until the final audio chunk is received or the stream is closed.” — [Pricing & Rate Limits](https://docs.fish.audio/developer-guide/models-pricing/pricing-and-rate-limits)
- Error shape, general: JSON `{ "message": "Invalid Token", "status": 401 }`. “A request whose body can’t be parsed returns a plain-text parse error instead.” Some 413 and 5xx “may not be JSON.” TTS and create-model schemas also allow `reason` (string or null) on 401, 402, and 503. — [Errors](https://docs.fish.audio/api-reference/errors); [Text to Speech](https://docs.fish.audio/api-reference/endpoint/openapi-v1/text-to-speech)
- Status table: 400 “Bad request: invalid parameters, or a reference_id / voice that doesn’t exist.” 401 “Invalid or missing API key.” 402 “No API credit for the model you called.” The action text says “On a $0 balance, use the model `s2.1-pro-free`.” 403 “Not permitted for this key/resource.” 404 “Model or voice not found.” 429 “Too many requests, for example when your account is at its concurrency limit.” 5xx “Server error.” “Retry 429 and 5xx with exponential backoff. Don’t retry other 4xx codes.” — [Errors](https://docs.fish.audio/api-reference/errors)
- JavaScript SDK “retries by itself: 429 and 5xx responses, and also 408, twice by default.” It throws `UnprocessableEntityError` for 422, and the example reads `err.body?.detail`. Python SDK “does not retry.” Python raises `AuthenticationError` (401), `RateLimitError` (429), `NotFoundError` (404), and `APIError` for other HTTP errors, with `e.status`, `e.message`, and `e.body` as raw text. — [Errors](https://docs.fish.audio/api-reference/errors)
- TTS OpenAPI lists 401, 402, and 503, not 400, 404, 422, or 429. The errors page is the cross-endpoint table. 503 on TTS is “The server cannot process the request due to a high load.” — [Text to Speech](https://docs.fish.audio/api-reference/endpoint/openapi-v1/text-to-speech)
- Fair use, free model only: “We reserve the right to throttle or limit access for usage patterns that look like abuse rather than development.” “no hard character cap.” No numeric fair-use ceiling was published. — [S2.1 Pro free blog](https://fish.audio/blog/s2-1-pro-free-api/)
- Wallet routes in the docs nav: `GET /wallet/{user_id}/api-credit` (“Get current API credit balance”) and `GET /wallet/{user_id}/package`. — nav on [Errors](https://docs.fish.audio/api-reference/errors)
- Coordinator, 1 December 2026: `GET /wallet/self/api-credit` and `GET /wallet/self/package` succeeded. — coordinator live check

### Inferences

- There is no documented per-voice rate limit. Five concurrent TTS or ASR calls is the whole pay-as-you-go budget.
- A raw adapter should not wait for `Retry-After`. Back off on 429 and 5xx. The JS SDK’s two retries are easy to miss if you copy only the HTTP call.
- 400 and 404 can both mean a bad `reference_id` (errors page versus 404 row). Branch on status, then read `message`.
- `user_id` `self` works for the wallet routes, from the live check. The OpenAPI path parameter is `{user_id}`.

### Gaps

- No published 429 body example, and no confirmation that 429 JSON includes `status` and `message` rather than an edge-proxy body.
- 422 is handled by the JS SDK but is absent from the errors status table. When TTS returns 422 was not found.
- No per-model concurrency figure, and no numeric fair-use cap for `s2.1-pro-free`.
- Wallet response fields were not fetched.

# Pricing and the free window

### Takeaway

On 1 December 2026 the pricing table still lists `s2.1-pro-free` at $0 per million UTF-8 bytes, and a $0 account still received audio from it. Older pages said that free window ran through 30 November 2026. No announcement was found that extends it or that ends it.

### Cited Findings

- TTS prices on the pricing page fetched 1 December 2026, “measured in millions of UTF-8 bytes”:
  - `drama-3`: $50.00 / M UTF-8 bytes
  - `s2.1-pro`: $15.00 / M UTF-8 bytes
  - `s2.1-pro-free`: $0.00 / M UTF-8 bytes
  - `s2-pro`: $15.00 / M UTF-8 bytes
  - `s1` “(deprecated, retiring December 31, 2026)”: $15.00 / M UTF-8 bytes
  - “1M UTF-8 bytes is approximately 180,000 English words, or about 12 hours of speech.” — [Pricing & Rate Limits](https://docs.fish.audio/developer-guide/models-pricing/pricing-and-rate-limits)
- The only end date on that fetched pricing page is for `drama-3`, not for the free model: “Through November 30, 2026 (until December 1, 00:00 PT / 08:00 UTC), `drama-3` is billed at a launch promotion price of $10.00 / M UTF-8 bytes.” After S1’s retirement date, “requests that specify `s1` are served by `s2.1-pro` and billed as `s2.1-pro`.” — [Pricing & Rate Limits](https://docs.fish.audio/developer-guide/models-pricing/pricing-and-rate-limits)
- ASR: `transcribe-1-pro` $0.36 / audio hour, `transcribe-1` $0.36 / audio hour, `transcribe-stream-1` $0.36 / session hour. Voice Design: `voice-design-1` “$0.01 / successful API request.” — [Pricing & Rate Limits](https://docs.fish.audio/developer-guide/models-pricing/pricing-and-rate-limits)
- Blog, Shijia Liao, June 2026, with later edits in the same post: free access “through November 30, 2026 — we'll communicate any changes with advance notice.” Earlier sentences in the same post still show the superseded dates (24 July, end of July, 31 August). “No SLA.” “No latency guarantee.” “Requests may be used to improve model quality.” “Products generating more than $1M ARR should contact us before using S2.1 Pro Free.” “Some commercial scenarios may have restrictions.” — [S2.1 Pro free blog](https://fish.audio/blog/s2-1-pro-free-api/)
- Changelog, 23 June 2026: “`s2.1-pro-free` is the same model at no cost through November 30, 2026 … under fair-use limits and without those guarantees.” — [Changelog](https://docs.fish.audio/developer-guide/getting-started/changelog)
- Marketing page, “Prices … checked October 29, 2026”: `fish-audio/s2.1-pro-free` “$0.00 / 1M UTF-8 bytes,” “Free through November 30, 2026, under fair-use limits.” — [OpenAI TTS alternative](https://fish.audio/openai-tts-alternative/)
- Models overview, as searched 1 December 2026, still describes `s2.1-pro-free` as “available at $0” “under fair-use limits” for “testing, prototyping, development, and smaller businesses,” with no end date in that card. — [Models Overview](https://docs.fish.audio/developer-guide/models-pricing/models-overview)
- Coordinator, 1 December 2026: `s2.1-pro-free` returned audio on a $0 account. `s2.1-pro` and `s1` returned 402. Model create also returned 201 on that $0 account. ASR returned 402 until the account had $1. — coordinator live check
- No blog post, changelog entry, or pricing note was found that says the free window was extended past 30 November 2026, or that it was turned off on 1 December 2026.

### Inferences

- Do not treat 30 November 2026 as an enforced cutoff on the evidence of 1 December. The last written end date is real, and so is the still-live $0 behaviour. A production adapter should send `s2.1-pro-free` only when that is an explicit choice, and it should handle 402 by failing over to a funded `s2.1-pro` call.
- Vietnamese text is billed on UTF-8 bytes, not characters. The only published conversion is for English words. Accented Vietnamese characters are more than one byte, so the same sentence costs more than English. No official Vietnamese byte ratio was found.
- `s3-pro` has no price in this table.

### Gaps

- No official sentence dated December 2026 that says the free model continues, ends, or changes price.
- No price for failed TTS requests, for `quality-guard`, or for the ASR that create-model runs when `texts` is omitted.
- Subscription credit “valid for its billing period and the next two” does not say two months in those words. Quote it as written.

# Terms, privacy, and voice-cloning policy

### Takeaway

The public terms require you to own the rights in uploaded audio, ban presenting speech as fully human, and allow Fish to train on “Usage Data and Content.” They do not mention a deceased person. Commercial use of unpaid services is forbidden in the 2024 terms, while 2026 product pages allow smaller businesses on the free model and ask products above $1M ARR to make contact. The only written no-training option is enterprise Zero Data Retention.

### Cited Findings

- Terms of Use, “Effective date: August 18, 2024,” URL `https://fish.audio/terms/`. Privacy Policy is incorporated. — [Terms of Use](https://fish.audio/terms/)
- Age: “You must be at least 13 years old to use the Services; however, children of all ages may use the Services if enabled by a parent or legal guardian.” COPPA paragraph: “We do not knowingly collect or solicit personally identifiable information from children under 16 years of age.” If they learn they have it, “we will delete that information as quickly as possible.” Contact `support@fish.audio`. Restriction (l): “send us any personal information of children under 13 or the applicable age of digital consent.” — [Terms of Use](https://fish.audio/terms/)
- Accounts: “You may not transfer your Fish.Audio Account to anyone else without our prior written permission.” “You will not share your Fish.Audio Account with anyone.” “you are responsible for all activities that occur using your credentials.” — [Terms of Use](https://fish.audio/terms/)
- Commercial use, same page: “You will only use the Services for your own internal, personal, non-commercial use, and not on behalf of or for the benefit of any third party.” “Notwithstanding the foregoing, if you are a user of Paid Services, you are licensed to use the Services for commercial uses and otherwise to the fullest extent possible under applicable law.” — [Terms of Use](https://fish.audio/terms/)
- The 2026 product pages do not repeat that unpaid-means-non-commercial rule. Models overview lists “smaller businesses” as a use of `s2.1-pro-free`. The blog says “Some commercial scenarios may have restrictions. Products generating more than $1M ARR should contact us before using S2.1 Pro Free,” and “For production commercial use with full licensing, SLA, and no data retention, refer to Fish Audio's paid plans.” — [Models Overview](https://docs.fish.audio/developer-guide/models-pricing/models-overview); [S2.1 Pro free blog](https://fish.audio/blog/s2-1-pro-free-api/)
- Prohibited uses include: infringing “the intellectual property rights or any other rights of anyone else”; violating law “including … privacy laws”; content that is “dangerous, harmful, fraudulent, deceptive, threatening, harassing, defamatory, obscene”; sharing an account; buying, selling, or transferring API keys “without our prior consent”; using output “to develop models that compete with Fish.Audio”; scraping; and (q) “use or distribute Content in a misleading way, including, without limitation, representing that the Content is entirely human generated. Further, if you distribute your Content to others, we encourage you to proactively disclose that such Content was created using artificial intelligence technologies so as not to mislead others of its origin.” — [Terms of Use](https://fish.audio/terms/)
- Multiple accounts, same paragraph: “if we detect activity we believe to be fraudulent or suspicious, we may cancel your earned credits, terminate your accounts, or restrict your IP addresses or other identifiers from registering new accounts.” This is an anti-evasion clause. It is not a general “one person, one account” rule. — [Terms of Use](https://fish.audio/terms/)
- Rights in uploads: “you won’t use, copy, reproduce … any Content not owned by you, (i) without the prior consent of the owner of that Content or (ii) in a way that violates someone else’s (including Fish.Audio’s) rights.” User Submissions must not “infringe any third party's copyrights or other rights (e.g., trademark, privacy rights, etc.).” “you represent and warrant you have all rights necessary” to contribute Content. — [Terms of Use](https://fish.audio/terms/)
- License you grant: for Personal User Submissions, a license “to display, perform, and distribute” them “for the sole purpose of making that Personal User Submission accessible to you and providing the Services.” The license is “royalty-free, perpetual, sublicensable, irrevocable, and worldwide,” with this limit: “when you delete your Fish.Audio Account, we will stop displaying your User Submissions (other than Public User Submissions, which may remain fully available) … but you understand and agree that it may not be possible to completely delete that content from Fish.Audio’s records.” — [Terms of Use](https://fish.audio/terms/)
- Training, headed “Usage Date and Content” on the page: “Usage Data and Content may be used to develop, train, or enhance artificial intelligence or machine learning models that are part of Fish.Audio’s products and services, including third-party components of the Services, and you authorize Fish.Audio to process your Usage Data and Content for such purposes.” “Usage Data” is “data and information about the provision, use, and performance of the Services.” — [Terms of Use](https://fish.audio/terms/)
- Removal: “You may remove your Content from the Services at any time.” “You must remove your Content if you no longer have the rights required by these terms.” Fish “reserve[s] the right to remove any Content from the Services at any time, for any reason … without notice.” Account deletion “may result in destruction of any Content associated with your account.” They “will try to provide advance notice” before they terminate an account, “but we may not.” — [Terms of Use](https://fish.audio/terms/)
- DMCA: “In accordance with the DMCA, we’ve adopted the following policy.” They may “block access to or remove material” they believe “has been illegally copied” and “remove and discontinue Services to repeat offenders.” Notices go to the Designated Agent at “1111B S Governors Ave STE 48109, Dover, DE 19904 United States.” A valid counter-notice can lead to restore “in 10 to 14 business days or more … at Fish.Audio’s discretion.” — [Terms of Use](https://fish.audio/terms/)
- Model objects expose `dmca_taken_down` and `takedown_category` of `dmca` or `policy`. — [Create Model](https://docs.fish.audio/api-reference/endpoint/model/create-model)
- Abuse reports: docs footer links “Report Abuse” to `mailto:support@fish.audio?subject=[Report Abuse] MODEL NAME`. — [Errors](https://docs.fish.audio/api-reference/errors) page footer
- Docs permission box, not the contract: only clone “Your own voice” or “Someone who gave you written permission.” “Never use celebrity or public figure voices without permission.” — [Voice Cloning Best Practices](https://docs.fish.audio/developer-guide/best-practices/voice-cloning)
- PVC release checkbox, web only: “I confirm I have permission to create and share this voice model.” — [Professional Voice Clone](https://docs.fish.audio/overview/platform/create-voice/professional-voice-clone)
- Privacy Policy, “Effective date: August 28, 2024,” `https://fish.audio/privacy/`. “User Content” is “Personal Information that is included in the input, file uploads, or feedback,” and the table lists sharing with “Service Providers,” “Advertising Partners,” “Analytics Partners,” “Business Partners,” and “Parties You Authorize.” — [Privacy Policy](https://fish.audio/privacy/)
- Retention: “We retain Personal Data about you for as long as necessary to provide you with our Services or to perform our business or commercial purposes.” “We retain Content as long as we need it to ensure that our systems are working appropriately, effectively and efficiently.” A later regional section says “there are occasions where we are likely to keep this data for five (5) years (or longer if required)” and “After you have terminated your use of our Services and the five (5) years retention period has lapsed, we store your information in an aggregated and anonymized format.” — [Privacy Policy](https://fish.audio/privacy/)
- Deletion rights exist as privacy requests, not as an API guarantee. CPRA: “You have the right to request that we delete the Personal Data that we have collected about you,” subject to exceptions, including “if deletion of your Personal Data involves disproportionate effort.” EU/UK and other regional sections also list access, rectification, and deletion via `support@fish.audio`. — [Privacy Policy](https://fish.audio/privacy/)
- Free-tier blog, separate from the privacy policy: “Data retention: Requests may be used to improve model quality — see our Privacy Policy.” — [S2.1 Pro free blog](https://fish.audio/blog/s2-1-pro-free-api/)
- No Fish page found in this pass says generated audio is watermarked, or that a watermark must be kept. The terms use a disclosure encouragement, quoted above, not a watermark requirement. — [Terms of Use](https://fish.audio/terms/)
- No clause found that says “deceased,” “estate,” “memorial,” or “posthumous.” The closest consumer rule is the rights warranty: you must have the rights, and you must not infringe privacy rights. — [Terms of Use](https://fish.audio/terms/)
- Customer Agreement, “Last updated August 10, 2026,” `https://fish.audio/enterprise-terms/`. This is an order-form contract. Section 6.2(3): “for any voice, speech, or other vocal or personal likeness of an identified or identifiable individual that is contained in, submitted as, cloned from, or generated using any Customer Materials or the Services, Customer has obtained and will maintain all rights, consents, and authorizations from the relevant individual(s) necessary for such submission, cloning, generation, and use … including under all applicable rights of publicity, privacy, and data protection laws.” — [Customer Agreement](https://fish.audio/enterprise-terms/)
- Same agreement, section 4.2: Customer must obtain “all third-party licenses, consents and permissions.” Customer grants Fish a license “during the Order Term to use the Customer Material as necessary for purposes of providing and/or improving the Services.” Customer keeps ownership of Customer Materials. — [Customer Agreement](https://fish.audio/enterprise-terms/)
- Section 4.4 Zero Data Retention, only “for certain Services, features, and models that Fish Audio designates as ZDR-eligible,” and only while the customer has enabled it. Then Fish “will not retain Customer Materials, including Inputs and Outputs, beyond the period strictly necessary to process the applicable request,” and “will not use Customer Materials to train, fine-tune, develop, test, or otherwise improve any Model.” Backups “will be deleted or overwritten in the ordinary course.” ZDR does not cover data kept “to comply with applicable law,” billing metadata, or a feature that “by its nature, requires retention.” “enabling ZDR may limit or disable certain Services features that depend on retention.” — [Customer Agreement](https://fish.audio/enterprise-terms/)
- Fees clause in that agreement: “any fees paid for API credits in advance” are “non-refundable.” — [Customer Agreement](https://fish.audio/enterprise-terms/)
- A separate “API terms” URL, distinct from `https://fish.audio/terms/` and `https://fish.audio/enterprise-terms/`, was not found.

### Inferences

- A memorial product that sells access is a commercial use. The 2024 terms allow that only for “Paid Services.” The 2026 free-model pages are more permissive for “smaller businesses” and only call out products above $1M ARR. Those sources conflict. The safer reading for a paid memorial product is to use paid `s2.1-pro`, not the free id, until Fish confirms the free id in writing.
- Cloning a dead person’s voice is not authorised by any special clause. The product still needs a rights basis of its own. The enterprise warranty asks for consent “from the relevant individual(s),” which a deceased person cannot give. The consumer terms ask for ownership or the owner’s consent and name privacy rights. Neither page says an estate, an executor, or next of kin is enough.
- Uploaded samples and generated speech are “Content.” The terms authorise training on Content. The free-model blog repeats that requests may be used to improve the model. Deleting a model or an account does not, on the written terms, guarantee that the bytes are gone.
- ZDR is the only clause that switches training off. It is in the enterprise agreement, it is opt-in, and it applies only to models Fish marks as eligible. A saved voice model may be one of the features that “requires retention,” so ZDR may not cover the clone itself. That interaction is not spelled out.
- There is no documented audio watermark to detect or to preserve. The obligation that does exist is not to present the speech as entirely human, plus an encouragement to disclose AI.

### Gaps

- No deceased-person, estate, or immortality-product clause.
- No statement that ZDR is available on a self-serve API account, or that a private voice model is ZDR-eligible.
- No retention period that is specific to uploaded voice samples or to generated audio files. The five-year sentence is general and conditional (“occasions where we are likely”).
- No technical watermark spec.
- No separate API acceptable-use policy beyond the Terms of Use, the best-practices permission box, and the free-tier blog.
- The advertising-partner share of “User Content” in the 2024 privacy table is broad. No 2026 update was found that narrows it for API audio.

# Official SDKs

### Takeaway

Use npm package `fish-audio` at 0.2.0 for TypeScript, or PyPI `fish-audio-sdk` (1.7.0 was the version surfaced on 1 December 2026). There is no `@fish-audio/sdk`. Both SDKs send MessagePack for reference audio. The JS client retries 429, 5xx, and 408 twice. The Python client does not retry. Both default the model to paid `s2.1-pro`.

### Cited Findings

- npm `fish-audio` version 0.2.0, updated 2026-11-25, license MIT, repository `fishaudio/fish-audio-typescript`. “To provide convenient Node.js program integration.” Dependencies include `@msgpack/msgpack` `^3.1.2` and `ws` `^8.18.3`. A 28 October 2025 commit “change[d] pkg name from fish-audio-sdk to fish-audio.” — [npm fish-audio](https://www.npmjs.com/package/fish-audio); [rename commit](https://github.com/fishaudio/fish-audio-typescript/commits/v0.0.3/)
- Docs: “This page describes `fish-audio` 0.2.0.” “The SDK requires Node.js 20 or later.” `import { FishAudioClient } from "fish-audio"`. `textToSpeech.convert(request, model?)` returns `Promise` of audio. Default model `"s2.1-pro"`. “Any other string is accepted, so a model released after this SDK version works without an update.” Pass `"s2.1-pro-free"` as the second argument. — [JavaScript SDK Reference](https://docs.fish.audio/api-reference/sdk/javascript/api-reference)
- JS `TTSRequest` fields the SDK page lists: `text`, `reference_id`, `references`, `format`, `mp3_bitrate`, `opus_bitrate`, `sample_rate`, `prosody`, `latency`, `chunk_length`, `normalize`, `temperature`, `top_p`, `max_new_tokens`, `repetition_penalty`, `min_chunk_length`, `condition_on_previous_chunks`, `early_stop_threshold`, `features`. `ReferenceAudio.audio` is a `File`. — [JavaScript SDK Reference](https://docs.fish.audio/api-reference/sdk/javascript/api-reference)
- JS realtime: `convertRealtime({ text: "" }, textStream(), backend?)`. Node only, because of the Authorization header. README shows `RealtimeEvents.AUDIO_CHUNK` yielding `Uint8Array` or `Buffer`. — [JavaScript SDK Reference](https://docs.fish.audio/api-reference/sdk/javascript/api-reference); [README](https://github.com/fishaudio/fish-audio-typescript)
- JS voice create: `client.voices.ivc.create({ title, voices: [new File(...)], description, visibility })`. The returned id field in that example is `voice._id`. — [Voice Cloning](https://docs.fish.audio/features/voice-cloning)
- Python package on the docs is `fish-audio-sdk`, import `from fishaudio import FishAudio` and `from fishaudio.types import ReferenceAudio`. `ReferenceAudio(audio=f.read(), text=...)`. `client.voices.create(...)` then `voice.id` and `voice.state` in the Python examples. Default model `s2.1-pro` since `fish-audio-sdk` 1.4.0. PyPI search on this pass surfaced `fish-audio-sdk` 1.7.0 with dependencies `ormsgpack`, `httpx`, `httpx-ws`, `pydantic`. — [Text to Speech feature](https://docs.fish.audio/features/text-to-speech); [PyPI fish-audio-sdk 1.7.0](https://pypi.org/project/fish-audio-sdk/)
- Python does not retry. JS retries 429, 5xx, and 408 twice. — [Errors](https://docs.fish.audio/api-reference/errors)
- A Go SDK page exists at `https://docs.fish.audio/api-reference/sdk/go/api-reference`. It was not read.
- Wallet helper on the JS client: `fishAudio.user.get_package()`. — [JavaScript SDK Reference](https://docs.fish.audio/api-reference/sdk/javascript/api-reference)

### Inferences

- A raw `fetch` adapter must copy these behaviours itself: `Authorization: Bearer`, `model` header on every call, `Content-Type: application/msgpack` with bin audio when `references` is set, multipart with a client-set boundary for `POST /model`, and WebSocket frames of `start` / `text` / `flush` / `stop` plus binary `audio` events. It must not inherit the SDK default model.
- If the team uses the JS SDK, pass `"s2.1-pro-free"` explicitly and decide whether the built-in two retries are wanted. The SDK’s id field for a created voice is `_id` in the JS example and `id` in the Python example. The HTTP body field is `_id`.

### Gaps

- The exact JS encode function was not opened, so the MessagePack type code is inferred from `@msgpack/msgpack` plus `format: binary`.
- Go SDK request shape was not read.
- Whether `fish-audio` 0.2.0’s TypeScript types include `language` and `pronunciation_dictionary` was not confirmed. The SDK field list on the docs page omits both names. The HTTP schema has them.

# Vietnamese quality

### Takeaway

Vietnamese is a supported TTS language on S2 and S2.1, and it is not in the top quality tier on Fish’s own S2 marketing page. The only numeric Vietnamese result found is for S2, not S2.1: word error 7.41% and speaker similarity 0.740 on the MiniMax multilingual set. Nothing found measures Vietnamese tone error. Fish ASR should not be trusted to hear Vietnamese.

### Cited Findings

- S2.1-Pro “supports 83 languages” with “automatic language detection.” The overview does not rank those 83. — [Models Overview](https://docs.fish.audio/developer-guide/models-pricing/models-overview)
- S2 Pro marketing FAQ: “Tier 1 languages (highest quality) include Japanese, English, and Chinese. Tier 2 languages include Korean, Spanish, Portuguese, Arabic, Russian, French, and German. Many additional languages are supported including Swedish, Italian, Turkish, Dutch, Hindi, Thai, Vietnamese, and more.” — [Fish Audio S2](https://fish.audio/s2/)
- Coordinator, 1 December 2026: a fast private model created from Vietnamese audio returned `languages: ['vi']` and `state: trained` immediately. `s2.1-pro-free` then spoke a Vietnamese line (about 2.0 s) and an English line (about 1.1 s) with that `reference_id`. — coordinator live check
- Fish Audio S2 technical report, arXiv:2603.08823v2, Table 3, “Minimax Multilingual Testset,” row Vietnamese. Word error rate (lower is better): MiniMax 0.880, ElevenLabs 73.415, Fish Audio S2 7.410, Fish Audio S1 78.130. Speaker similarity (higher is better): MiniMax 0.743, ElevenLabs 0.369, Fish Audio S2 0.740, Fish Audio S1 0.664. The paper says Fish S2 had the lowest WER in 11 of 24 languages and the highest SIM in 17 of 24, and that “MiniMax-Speech and ElevenLabs still maintain an advantage in certain low-resource languages.” The Vietnamese row is one where MiniMax’s WER is lower (0.880 vs 7.410) and SIM is almost tied (0.743 vs 0.740). — [Fish Audio S2, arXiv:2603.08823v2](https://arxiv.org/html/2603.08823v2)
- The same paper’s long-audio benchmark is English and Chinese only. Its “as low as 100 ms” TTFA claim is not language-specific. — [Fish Audio S2, arXiv:2603.08823v2](https://arxiv.org/html/2603.08823v2)
- S2.1 product copy says “improved quality, latency, and throughput over S2-Pro” and does not publish a Vietnamese number. — [Models Overview](https://docs.fish.audio/developer-guide/models-pricing/models-overview); [Changelog](https://docs.fish.audio/developer-guide/getting-started/changelog)
- GitHub discussion 1217 (April 2026) is about local S2-Pro versus the web demo, Korean emotion tags, and reference-audio quality. A comment says real human speech works better than TTS-generated reference audio, and that “around 30s+” of expressive reference helped that user. A Fish reply quoted there says the Hugging Face S2 Pro weights “are identical” to production and blames the gap on the web “orchestration pipeline,” including text normalization. The thread does not evaluate Vietnamese tones. — [fish-speech discussion 1217](https://github.com/fishaudio/fish-speech/discussions/1217)
- ASR live failure: `language=vi` on Vietnamese audio returned Cantonese Chinese text. The ASR doc says a hint “does not force the transcript into that language.” — coordinator live check; [Speech to Text](https://docs.fish.audio/api-reference/endpoint/openapi-v1/speech-to-text)

### Inferences

- S2.1 can speak Vietnamese text in a cloned voice. That is shown by the model language tag `vi` and by a successful free-tier synthesis. It is not a quality score.
- Treat Vietnamese as below English, Chinese, and Japanese on Fish’s own S2 tier list. S2.1 has not published a new tier list. Do not assume the S2.1 “improved quality” line closes that gap.
- The 7.41% WER is intelligibility under that paper’s recognizer, on S2, not a tone-accuracy rate and not an S2.1 result. Speaker similarity near MiniMax’s does not prove the tones are right.
- For a memorial clone, supply a human Vietnamese transcript. Do not let create-model’s ASR write `texts`.

### Gaps

- No S2.1 Vietnamese WER, SIM, or listening test was found.
- No independent test of Vietnamese tone (sắc, huyền, hỏi, ngã, nặng) on Fish S2 or S2.1 was found.
- No community report that specifically scores Fish Vietnamese against ElevenLabs or MiniMax, beyond the S2 paper’s table.
- The paper does not say which recognizer produced the Vietnamese WER, or whether tone errors were counted as word errors.
