# ElevenLabs SDK gap map

Static review of the shipped npm tarballs, plus a comparison with Posthumous. No package was executed. No API key is recorded here.

Labels: **Observed** means the text is in the tarball. **Inference** means a design conclusion from that text. **Unknown** means the tarball does not show it.

## Packages

| Package | Version | Tarball SHA-256 | Packed / unpacked | Module shape |
|---|---|---|---|---|
| `@elevenlabs/client` | 1.38.0 | `00a41c3255b0f337aee54b2b4493844f5edf023590b98356493fcbd6d975a36f` | 828 KB / not remeasured | `"type": "module"`, `exports` map, depends on `livekit-client` ^2.21.0 and `@elevenlabs/types` 0.31.0 |
| `@elevenlabs/react` | 1.24.0 | `c57c92c6c74f3ad7066ebe6e73b693492d8fef54f9c186a4c77768bd5a7ca421` | 66 KB | `"type": "module"`, depends only on `@elevenlabs/client` 1.38.0 |
| `@elevenlabs/elevenlabs-js` | 2.80.0 | `cdf3239995471ae09ab9298c431af9d5f088e62ab9d73b94ed982f19ba7d344a` | 2.9 MB / 33.6 MB, 28,823 files | CommonJS (`main: ./index.js`, no `"type"`, no `exports`). Runtime dependency: `ws` ^8.18.3. Fern header `X-Fern-SDK-Version: 2.80.0` |

REA (`rea-agents` 6.10.1, `analyze-javascript-application --detail summary`) ran on Node 26.12.1. The host Node 26.0.0 is below that CLI's floor.

| Package | Parent Evidence | Summary view | Scope |
|---|---|---|---|
| client | `ev_a857bb00a5b1e9b5a7d4563167922ad3c410d08755b0ff5de0889d3be7161d77` | `ev_979755df100976a4bc294ba8a5f9646b0f6bfc096cfa0c74445f1b1de2a8cb4e` | Full extracted tree (246 files). Artifact SHA-256 `fe582af82259f42f219bbaf62c47531d044492bf01940882c3d1d21db0efaf9e` |
| react | `ev_01a9b4cfc1a034a1f65e5461d17616f50dc6660b3c4a7c48e4f28384d918f8ad` | `ev_fc2a95a577d78a750eb2bc37604911e376f70ce901d62557a39db89df23ff645` | Full extracted tree (71 files). Artifact SHA-256 `ccab24c518403deb2f073bf54fb393f92551f25f9674c0d6e1b3211b6b74d4f7` |
| elevenlabs-js | `ev_02077201d441c8994188ddd385c69bae0819baa28a5d7da89df96fea5998d148` | `ev_eaee803fde438a660771b39858507d2ad19cfd5681ca3854e385bf8e6c468621` | 274 selected `.js` files (clients, fetcher, wrapper, signed-URL request). `dist/` duplicate and `serialization/` were not selected. Request shapes below were confirmed by reading the `.d.ts` files. Artifact SHA-256 of the whole tree `4d8cc4c1d14e1930500122e100d210174e6f68cfcbc146d758f6e21a1aebf579` |

REA reports semantic alias-selection budgets and thousands of graph unknowns. Those limits do not change the file citations below. Static analysis did not observe a live socket.

## 1. Conversational AI client (`@elevenlabs/client`, `@elevenlabs/react`)

`@elevenlabs/react` re-exports the client and wraps `Conversation.startSession` in React context. It does not implement a second transport. Evidence: `react/package/dist/index.d.ts`, `react/package/dist/conversation/useConversation.d.ts`.

### Transport

| Fact | Evidence |
|---|---|
| Two transports: `websocket` and `webrtc`. Default for voice is WebRTC. Default for `textOnly` is WebSocket. `signedUrl` forces WebSocket and throws if combined with `webrtc`. `conversationToken` forces WebRTC. | `client/package/dist/utils/ConnectionFactory.js` |
| WebSocket origin `wss://api.elevenlabs.io`, path `/v1/convai/conversation?agent_id=`. Subprotocol `convai`. Optional second subprotocol `bearer.<authorization>`. | `client/package/dist/utils/WebSocketConnection.js` |
| WebRTC uses LiveKit. Default signal URL `wss://livekit.rtc.elevenlabs.io`. Room token is the conversation token. Input and output formats are fixed `pcm_48000` in this client. `interrupt()` on the WebRTC output is a no-op; the comment says the server handles interruption. | `client/package/dist/utils/WebRTCConnection.js` |
| Public `agentId` lets the browser call `GET {origin}/v1/convai/conversation/token?agent_id=`. A 401 is rewritten to say authentication is on and no token was supplied. | same file, `create()` |
| Private WebSocket config is `signedUrl` and forbids `agentId`. Private WebRTC config is `conversationToken` and forbids `agentId`. | `client/package/dist/utils/BaseConnection.d.ts` (`PublicSessionConfig`, `PrivateWebSocketSessionConfig`, `PrivateWebRTCSessionConfig`) |

**Inference.** The safe browser pattern is: the developer's server holds `xi-api-key`, calls `getSignedUrl` or `getWebrtcToken`, and returns only that URL or token. The client never puts the API key in page JavaScript when the caller passes `signedUrl` or `conversationToken`.

**Observed risk.** If the page passes `agentId` and the agent has auth off, `WebRTCConnection.create` fetches the token from ElevenLabs directly. The websocket path can also open `wss://api.elevenlabs.io/v1/convai/conversation?agent_id=` with no key. That path is the one to reject for Posthumous.

Server methods that mint those credentials (key stays on the server):

| Method | HTTP |
|---|---|
| `client.conversationalAi.conversations.getSignedUrl({ agentId })` | `GET /v1/convai/conversation/get-signed-url` |
| `client.conversationalAi.conversations.getWebrtcToken({ agentId })` | `GET /v1/convai/conversation/token` |

Files: `elevenlabs-js/package/api/resources/conversationalAi/resources/conversations/client/Client.d.ts` and `Client.js`. Request fields include `agentId`, `includeConversationId`, `branchId`, `versionId`, `environment`, `debugEventsRequest` (`ConversationsGetSignedUrlRequest.d.ts`).

### Session protocol (WebSocket JSON)

First server message must be `conversation_initiation_metadata` (`conversation_id`, `agent_output_audio_format`, `user_input_audio_format`). The client parses formats as `pcm_<rate>` or `ulaw_<rate>`. Missing user format defaults to `pcm_16000`. On open the client sends `conversation_initiation_client_data` (overrides). Source: `WebSocketConnection.js`, `BaseConnection.js` `parseFormat`.

| Direction | Wire | Client behaviour |
|---|---|---|
| In | `user_transcript` / `user_transcription_event.user_transcript` | `onMessage` |
| In | `agent_response` / `agent_response_event` | `onMessage`; sets current event id |
| In | `audio` / `audio_event.audio_base_64` | queued until an output listener exists, then played |
| In | `interruption` | records `event_id`, mode `listening`, output `interrupt()` |
| In | `ping` / `ping_event.event_id` | client sends `{ type: "pong", event_id }` before `onPing` |
| In | `client_tool_call` | runs `clientTools[tool_name]`, sends `client_tool_result` |
| In | `vad_score` | `onVadScore` only. It does not change `mode` |
| Out | `{ user_audio_chunk: base64 }` | every worklet chunk, including silence. Volume is unused (`TODO` in `attachInputToConnection.js`) |
| Out | `{ type: "contextual_update", text, context_id? }` | `sendContextualUpdate` |
| Out | `{ type: "user_message", text }` | `sendUserMessage` |
| Out | `{ type: "user_activity" }` | throttled `sendUserActivity` |

Dispatch switch: `client/package/dist/BaseConversation.js`. Event names: `client/package/dist/utils/events.d.ts`.

**Unknown.** The numeric VAD threshold and who decides the turn live on the ElevenLabs agent, not in this SDK. The browser only displays `vad_score`.

### Capture (WebSocket path)

`client/package/dist/platform/web/input.js` and `client/package/worklets/rawAudioProcessor.js`.

| Item | Observed value |
|---|---|
| `getUserMedia` | `echoCancellation: true`, `noiseSuppression: true`, `autoGainControl: true`, `channelCount: { ideal: 1 }`, then spread `voiceIsolation: true` |
| Sample rate | `AudioContext({ sampleRate })` only when `getSupportedConstraints().sampleRate` is true. Otherwise libsamplerate in the worklet |
| Chunk | default 25 ms (`DEFAULT_INPUT_CHUNK_DURATION_MS`). Buffer size = `sampleRate * chunkMs / 1000` |
| Encoding | Float32 clamped to [-1, 1], scaled to int16. `ulaw` uses a µ-law table (comment cites wavefile). Muted capture sends zeros, not a closed socket |
| Device id | `{ exact }` except iOS, which uses `{ ideal }` |

Scribe microphone (`scribeMicrophone.js`) targets 16 kHz, same three processing flags defaulting true, and does not set `voiceIsolation`.

### Playback (WebSocket path)

`client/package/dist/platform/web/output.js` and `client/package/worklets/audioConcatProcessor.js`.

| Item | Observed value |
|---|---|
| Graph | worklet → `GainNode` → `AnalyserNode` → `MediaStreamDestination` → hidden `<audio autoplay>` |
| Queue | worklet holds buffers. `chunk_start` reports alignment for chunks that actually start |
| Interrupt | post `interrupt`, exponential gain ramp to 0.0001 over `resetDuration` (default 2000 ms), then `clearInterrupted` which drops the queue |
| Volume | `setVolume` clamps to [0, 1] and sets `gain.gain.value` (`VoiceConversation.js`) |
| Visualiser | `getByteFrequencyData` resamples bins from 100 Hz to 8000 Hz (`utils/volumeProvider.js`). `getInputByteFrequencyData` uses 1024 bins |
| Mode | `speaking` when an audio event is accepted. `listening` when the worklet posts `{ type: "process", finished: true }` or on interruption |

### Status

`Status`: `disconnected | connecting | connected | disconnecting`. `Mode`: `speaking | listening`. `startSession` emits `connecting`, then `connected` after setup. Failure emits `disconnected` and calls `endSession` if the object exists. `isOpen()` is `status === "connected"`. Files: `types.d.ts`, `VoiceConversation.js`.

### Errors, reconnect, cleanup

| Topic | Observed |
|---|---|
| Connect failure | `SessionConnectionError` with close code and reason (`utils/errors.js` usage in `WebSocketConnection.js`) |
| Socket error | disconnect reason `error` on a zero-delay timeout, so a following `close` can replace it |
| Close 1000 | reason `agent`. Any other code is `error`. User end calls `socket.close(1000, "User ended conversation")` |
| WebRTC close | `CLIENT_INITIATED`, `PARTICIPANT_REMOVED`, `ROOM_DELETED`, `ROOM_CLOSED` map to `agent`. Other LiveKit reasons map to `error` |
| Reconnect | No conversation-level reconnect, no new token, no resume of a voice session. `persistentSession` is text-only and marked experimental. LiveKit reconnect strings in `dist/lib.iife.js` belong to the bundled LiveKit client, not to a Posthumous-style reauthorize |
| Cleanup | `handleEndSession` detaches playback, runs strategy cleanup, `input.close()` (stop tracks, disconnect nodes, `port.close`, `AudioContext.close`), `output.close()` (stop element tracks, `srcObject = null`). Wake lock released in `platform/web/VoiceSessionSetup.js` |

### Mobile Safari and related

| Workaround | File |
|---|---|
| iOS detection includes iPadOS 13+ (`Mac` UA and `ontouchend`) | `platform/web/compatibility.js` |
| `deviceId: { ideal }` on iOS | `input.js` `getDeviceIdConstraint` |
| Optional headphone/airpod/earphone input when `preferHeadphonesForIosDevices` | `input.js` |
| Unlock: on first `touchstart` / `touchend` / `click` (capture), create an `AudioContext`, play a 1-frame buffer, `resume`, stash for 30 s | `platform/web/audioUnlock.js` |
| Prime ~100 ms of silence into the worklet so iOS treats the element as playing. µ-law silence is `0xFF`, not `0x00` | `output.js` `maybePrimeIosPlayback` |
| `setSinkId` missing throws `"setSinkId is not supported in this browser"` | `output.js` |
| Android default `connectionDelay` 3000 ms. iOS delay falls through to `default` (0) unless the caller sets `ios` | `utils/applyDelay.js` |
| Firefox: output `AudioContext({ sampleRate })` is tried and falls back; comment says Firefox rejects the microphone `sampleRate` constraint but accepts the agent rate on the context | `output.js`, `scribeMicrophone.js` |

### Realtime STT inside the same client

This is Scribe, not the agent. `Scribe.connect` builds `wss://api.elevenlabs.io/v1/speech-to-text/realtime` and puts `token` and `model_id` in the query (`scribe/scribe.js`). Example model id in the comment is `scribe_v2_realtime`. Audio frames are `{ audio_base_64, commit, sample_rate }`. `commit()` sends an empty chunk with `commit: true`. `CommitStrategy.VAD` is a query flag; the server commits. VAD query bounds: silence 0.3–3.0 s, threshold 0.1–0.9, min speech/silence 50–2000 ms. Browser mic worklet buffers 4096 float samples, linear-interpolates to 16 kHz, emits PCM16 (`worklets/scribeAudioProcessor.js`).

**Observed.** The browser Scribe client requires a `token` argument. It does not read an API key. The server wrapper (`elevenlabs-js/package/wrapper/realtime/scribe.js`) will send `xi-api-key` when no token is passed, and the comment says a single-use token takes precedence so the key must not be sent with it.

## 2. Server SDK (`@elevenlabs/elevenlabs-js` 2.80.0)

Auth header on every generated call: `xi-api-key` from `apiKey` or `process.env.ELEVENLABS_API_KEY` (`BaseClient.js`). Production bases: `https://api.elevenlabs.io`, plus US, EU, India, Singapore (`environments.js`).

### Retries and timeouts

| Knob | Observed default |
|---|---|
| `maxRetries` | 2 (`BaseClient.d.ts`; `core/fetcher/requestWithRetries.js` `DEFAULT_MAX_RETRIES = 2`) |
| Retryable statuses | 408, 429, and any status ≥ 500 |
| Backoff | `Retry-After` (seconds or HTTP-date), else `X-RateLimit-Reset` (unix seconds) with positive jitter, else 1 s × 2^attempt, cap 60 s, ±10% jitter |
| Per-call timeout | Generated methods seen (IVC, voice delete, TTS, STT, single-use token) use `(timeoutInSeconds ?? 240) * 1000`. There is no global timeout when `timeoutMs` is omitted (`makeRequest.js`) |

**Inference.** A 240 s default plus two retries that may each wait 60 s will outlive a typical Vercel function budget.

### Instant voice clone and delete

| Call | HTTP | Body |
|---|---|---|
| `client.voices.ivc.create` | `POST /v1/voices/add` multipart | required `name`, `files[]` (`files` repeated). Optional `remove_background_noise` (boolean string), `description`, `labels` JSON. Labels keys documented as language, accent, gender, age |
| `client.voices.delete(voiceId)` | `DELETE /v1/voices/{voice_id}` | none |

Files: `api/resources/voices/resources/ivc/client/Client.js`, `requests/BodyAddVoiceV1VoicesAddPost.d.ts`, `api/resources/voices/client/Client.js`. IVC maps HTTP 422 to `UnprocessableEntityError`. Every other status becomes `ElevenLabsError` with `statusCode`, `body`, and `rawResponse`.

### TTS

| Call | HTTP | Returns |
|---|---|---|
| `textToSpeech.convert` | `POST /v1/text-to-speech/{voice_id}` | `ReadableStream<Uint8Array>` |
| `textToSpeech.convertWithTimestamps` | `POST .../with-timestamps` | JSON audio + alignment |
| `textToSpeech.stream` | `POST .../stream` | `ReadableStream<Uint8Array>` |
| `textToSpeech.streamWithTimestamps` | `POST .../stream/with-timestamps` | SSE-style chunk stream |

Shared body (`BodyTextToSpeechFull.d.ts`): required `text`. Optional `modelId`, `languageCode`, `voiceSettings`, `outputFormat` (`codec_sample_rate_bitrate`), `optimizeStreamingLatency` 0–4, `pronunciationDictionaryLocators` (max 3), `seed`, `previousText` / `nextText`, `previousRequestIds` / `nextRequestIds` (max 3), `applyTextNormalization` `auto|on|off`, `enableLogging`, `usePvcAsIvc`, `audioEffects`. Comment: MP3 192 kbps needs Creator tier; PCM/WAV 44.1 kHz needs Pro; µ-law is the Twilio shape; reverb/pan rejected (400) for `ulaw_*`, `alaw_*`, `pcm_*`.

### WebSocket TTS input

Message types only. No `new WebSocket` and no URL string `stream-input` anywhere in the package.

| Type | Fields | File |
|---|---|---|
| `InitializeConnection` | `text` must be `" "`. Optional `voiceSettings`, `generationConfig`, `pronunciationDictionaryLocators` (first message only), `xiApiKey` or `authorization` (first message only) | `api/types/InitializeConnection.d.ts` |
| `SendText` | `text` should end with one space. `flush: true` forces the tail. `tryTriggerGeneration` | `api/types/SendText.d.ts` |
| `CloseConnection` | `text: ""` | `api/types/CloseConnection.d.ts` |
| `AudioOutput` | `audio` base64 of the selected format, default described as MP3. Optional alignment | `api/types/AudioOutput.d.ts` |
| `FinalOutput` | `isFinal?: true`, audio null when complete | `api/types/FinalOutput.d.ts` |

`SingleUseTokenType` includes `"tts_websocket"` as well as `"realtime_scribe"` and `"batch_scribe"` (`api/types/SingleUseTokenType.d.ts`).

**Unknown.** The websocket URL, query (`output_format`, model), and whether `tts_websocket` tokens are accepted on that socket. The resource directory name `v1TextToSpeechVoiceIdStreamInput` is a Fern name, not an observed path.

### Speech to text

`speechToText.convert` → `POST /v1/speech-to-text` (`speechToText/client/Client.js`).

`BodySpeechToTextV1SpeechToTextPost.d.ts` (example sets `modelId: "scribe_v2"`):

| Field | Notes in the type |
|---|---|
| `modelId` | required |
| `file` | one of `file` or URL. Comment: ≥ 100 ms, < 5 GB |
| `languageCode` | ISO 639-1 or 639-3, optional |
| `tagAudioEvents` | laughter, footsteps, and similar |
| `timestampsGranularity` | `'word'` or `'character'` (enum lives in the generated types) |
| `diarize` | speaker annotation. `diarizationThreshold` only when `diarize` and `numSpeakers` is unset. Comment: model default often 0.22 |
| `keyterms` | max 1000, each ≤ 50 chars and ≤ 5 words. Comment: +20% cost; >100 terms bills at least 20 s |
| `token` | single-use token from `POST /v1/single-use-token/batch_scribe`, one use, comment says 15 minutes |
| also | `noVerbatim`, `numSpeakers` (max 32), `fileFormat` `pcm_s16le_16` or `other`, `webhook`, `temperature`, `seed`, `entityDetection`, `entityRedaction` |

Realtime: `client.speechToText.realtime.connect` in `wrapper/realtime/scribe.js` opens `ws` to the same `/v1/speech-to-text/realtime` query as the browser client. Token path sends no `xi-api-key`. Key path sends the header.

Mint: `client.tokens.singleUse.create("realtime_scribe", { maxSessionDurationSeconds })` → `POST /v1/single-use-token/realtime_scribe?max_session_duration_seconds=` (`tokens/resources/singleUse/client/Client.js`). The batch twin is the `batch_scribe` token type.

### Pronunciation dictionaries

| Call | HTTP |
|---|---|
| `pronunciationDictionaries.createFromRules({ name, rules, description?, workspaceAccess? })` | `POST /v1/pronunciation-dictionaries/add-from-rules` |
| `createFromFile` | `POST /v1/pronunciation-dictionaries/add-from-file` |
| `rules.add` / `rules.set` / `rules.remove` | dictionary id in the path |

A rule is either `{ type: "alias", stringToReplace, alias, caseSensitive?, wordBoundaries? }` or `{ type: "phoneme", stringToReplace, phoneme, alphabet: "ipa" }`. File: `.../requests/BodyAddAPronunciationDictionaryV1PronunciationDictionariesAddFromRulesPost.d.ts`.

### Subscription probe

`client.user.subscription.get()` → `GET /v1/user/subscription`.

`Subscription` (`api/types/Subscription.d.ts`) includes `tier`, `characterCount`, `characterLimit`, `voiceSlotsUsed`, `voiceLimit`, `voiceAddEditCounter`, `canUseInstantVoiceCloning`, `canUseProfessionalVoiceCloning`, `canExtendVoiceLimit`, `status`. The IVC gate the portal needs is the boolean `canUseInstantVoiceCloning`.

### Headers and errors

| Surface | Observed |
|---|---|
| Request id | `ElevenLabsError.requestId` reads `rawResponse.headers.get("x-request-id")` (`errors/ElevenLabsError.js`). Success data does not include it unless the caller uses `.withRawResponse()` (`core/fetcher/HttpResponsePromise.js`) |
| Character cost header | No accessor and no string `character-cost` or `x-character-count` in this package. `characterCount` on the subscription object is account usage, not a per-response header |
| Status codes | Preserved on `ElevenLabsError.statusCode`. 422 on the IVC/TTS/STT methods checked is `UnprocessableEntityError`. Timeout is `ElevenLabsTimeoutError` |
| `quota_exceeded` | A realtime STT `message_type` (`ScribeQuotaExceededErrorPayload.d.ts`) and a receptionist comment. Not a REST error subclass for voices or STT convert |
| `voice_limit_reached` | The string does not occur in the package. A full voice library would arrive as `ElevenLabsError.body` with whatever JSON the API returns |

**Unknown.** The live header name for per-request character cost. Read `rawResponse.headers` (or `response.headers` on a hand-written `fetch`) and record the names before billing against them.

## 3. What Posthumous already has

| Piece | Where | Relevance |
|---|---|---|
| LLM calls | `packages/router` `createRouter`, `loadProviderKeys`, `acquireKey`. No ElevenLabs provider in `catalog.ts` | The interactive reply must come from this router |
| Key fingerprints | `packages/router/src/keys.ts` SHA-256 prefix, list env plus `PREFIX_1..9` | Pattern for six STT keys. Do not reuse the LLM pace bucket |
| Quota | `quota_ledger` in `packages/db/migrations/0005_runtime_lifecycle.sql`: `RESERVED / COMMITTED / RELEASED / EXPIRED`, unique `idempotency_key` | Credit ledger already has a shape. It is not wired to a vendor |
| Object storage | `packages/storage`: quarantine, presign, SHA-256, promote. No audio session type | Capture uploads can use presigned PUT. Microphone bytes stay out of logs (AGENTS.md invariant 7). `microphone_raw_retention: disabled` in `packages/contracts/src/limits.ts` |
| Synthetic voice | ADR 0005 and `defaultFeatureFlags.synthetic_voice: false`. ABAC returns `feature_blocked` (`packages/core/src/abac.ts`) | IVC, cloned TTS, and avatar stay off until the ADR exit (contract, consent event, B06/B07 tests, new ADR) |
| Voice product | `research/BUILD.md` §8 state machine and batch B06 | Streaming ASR, push-to-talk, original audio, generic narrator. Provider TTS only after eligibility |

BUILD §8 already asks for a short-lived browser token, echo cancellation, VAD with a push-to-talk fallback, barge-in that drops stale audio, and reconnect that reauthorizes from the last committed turn. That is the target. The Agents SDK is a different product: the agent LLM, tools, and voice are ElevenLabs-hosted.

## Gap map

| SDK pattern | Decision | Why |
|---|---|---|
| `@elevenlabs/client` + `@elevenlabs/react` as the session | **Reject** | They start an ElevenLabs agent. The reply LLM would not be `@posthumous/router`. WebRTC pulls `livekit-client`. Public `agentId` can obtain a token in the browser |
| Signed URL / conversation token minted on the server | **Adapt** | Same rule for Scribe: the browser receives a single-use token from a Posthumous route. The route holds the key. Do not mint ConvAI tokens |
| Agent JSON protocol (`user_transcript`, `agent_response`, tools, ping/pong, contextual update) | **Reject** | Those events belong to the ElevenLabs agent. Posthumous turns already have a ledger. A local session machine should emit its own states |
| `getUserMedia` constraints (echo, noise, AGC, mono, `voiceIsolation`) | **Inherit** | Matches BUILD §8. Keep `voiceIsolation` behind a support check so older Safari does not reject the whole constraint set. **Unknown** whether every Safari build accepts `voiceIsolation` |
| AudioWorklet PCM16 capture, 16 kHz for STT, chunking | **Adapt** | Use it for push-to-talk and for optional realtime Scribe. Do not ship their agent worklet as a black box if CSP must allow `blob:`. Prefer a same-origin processor, which their `workletPaths` option already allows |
| µ-law table | **Reject** for v1 | Twilio telephony is not the portal. PCM16 or the browser's encoded file is enough for `scribe_v2` |
| Playback queue, interrupt ramp, 100–8000 Hz meter, gain | **Adapt** | Use the meter for the capture quality UI now. Use the queue only if a later ADR allows synthetic playback. Until then, playback is original media or `speechSynthesis` with the "not the subject" label (ADR 0005) |
| iOS unlock, `{ ideal }` device id, µ-law silence `0xFF`, hidden `<audio>` prime | **Inherit** when we own an `AudioContext` | These are browser bugs, not vendor features |
| Agent VAD / `vad_score` as turn-taking | **Reject** | The score is an agent event. Local push-to-talk is the v1 control. Optional local energy gate can warn "too quiet". Server Scribe `commit_strategy=vad` is a later option and still does not choose the LLM turn by itself |
| Status `connecting/connected` and mode `listening/speaking` | **Adapt** | Map onto BUILD `IDLE → LISTENING → FINALIZING_ASR → THINKING → VERIFIED_OUTPUT → SPEAKING`. Do not copy the two-value mode if the router step is invisible |
| Agent reconnect | **Reject** | The SDK does not reauthorize. BUILD wants reauthorize plus the last committed turn, and no replay of cut audio |
| Cleanup (stop tracks, close context, drop `srcObject`) | **Inherit** | Required so the mic indicator goes away |
| `voices.ivc.create` / `voices.delete` | **Adapt, gated** | Implement the call, then refuse it unless `synthetic_voice` is on, ABAC allows it, consent is stored, and `canUseInstantVoiceCloning` is true for the key that would be charged. Today the flag is off, so the function returns `feature_blocked` and does not call ElevenLabs |
| `canUseInstantVoiceCloning` via `GET /v1/user/subscription` | **Inherit as a probe** | Call it per key, cache the boolean, do not treat `characterCount` as the Posthumous ledger |
| TTS convert/stream/timestamps and websocket input | **Reject until ADR 0005 exits** | Cloned or vendor voice is synthetic voice. Generic narration stays `speechSynthesis` on the device. After the ADR, prefer HTTP `stream` with a short timeout over the untyped websocket (no URL in this SDK) |
| `speechToText.convert` (`scribe_v2`, diarize, timestamps, keyterms, language) | **Adapt** | This is B03/B06 transcription, not a clone. Server holds the key. Diarize and keyterms add cost; make them explicit ledger units |
| Realtime Scribe + `POST /v1/single-use-token/realtime_scribe` | **Adapt, second** | Push-to-talk file STT is the smaller first slice. Realtime is how interim text matches BUILD, still with our router on commit |
| Pronunciation dictionaries | **Reject for now** | Only useful once cloned TTS is allowed. They are not needed for STT |
| Six-key STT pool | **Adapt from the router** | Separate provider id, six secrets, fingerprint, RPM acquire. Free-tier keys are STT-only in policy: the pool must not be passed to IVC or TTS |
| Credit ledger | **Adapt `quota_ledger`** | Reserve before the STT call, commit with the idempotency key, release on failure. Vendor `characterCount` is a reconciliation probe, not the viewer's balance |
| Response headers | **Adapt** | Hand-written `fetch` reads `x-request-id` and every `x-*` cost header into the ledger row. The SDK has no cost-header field |
| Error strings `quota_exceeded`, `voice_limit_reached` | **Adapt as body classifiers** | Do not expect subclasses. Classify status plus `body.detail.status` (shape **unknown** until a sandbox error is captured). 401/403 retire a key. 429 waits. 422 does not retry |

## Server SDK or `fetch`

**Recommendation: `fetch` in `packages/voice`. Do not depend on `@elevenlabs/elevenlabs-js`.**

| Concern | Observed SDK | `fetch` |
|---|---|---|
| Bundle | 33.6 MB unpacked, 28,823 files, CJS, no `exports` map. `prepack` copies `dist/` onto the package root, so the tarball contains the tree twice. Importing one client still pulls Fern serializers. `ws` is a dependency even for REST | One module per route. No `ws` until realtime STT is actually opened on the server |
| ESM | Posthumous packages are TypeScript ESM. This SDK is `require` | Native `fetch` in the Next.js server runtime |
| Headers | Cost headers are not modelled. Request id only on the error object or `withRawResponse()` | The caller owns `response.headers` |
| Timeouts | 240 s and 2 retries on 408/429/5xx | Set a budget inside the Vercel function limit. Retry 429/5xx once, with a cap, and do not retry IVC or STT blindly if the body may have been accepted |
| Surface | Hundreds of unused resources (music, dubbing, ConvAI, studio) | IVC, delete, subscription, STT convert, single-use token. TTS added only after ADR 0005 |

`@elevenlabs/client` and `@elevenlabs/react` stay out of `apps/web`. They are the agent SDK.

## Module design

`packages/voice` is server-only. It never exports a browser entry. It does not log bodies, transcripts, or keys (AGENTS.md invariant 7). Model calls for the reply stay in `@posthumous/router` (invariant 5). `withOwner` is not used on the request path.

```text
packages/voice
  src/rest.ts          fetch JSON and multipart. xi-api-key header. timeout. one retry.
  src/errors.ts        status, request id (x-request-id), raw body code. no secret in message.
  src/keys.ts          load six STT keys. fingerprint. acquire / cool down. STT purpose only.
  src/probe.ts         GET /v1/user/subscription. cache canUseInstantVoiceCloning per fingerprint.
  src/stt.ts           POST /v1/speech-to-text. model scribe_v2. optional diarize, timestamps, keyterms, language_code.
  src/token.ts         POST /v1/single-use-token/realtime_scribe. returns token only.
  src/ledger.ts        reserve / commit / release on quota_ledger. units = audio seconds or vendor cost header.
  src/ivc.ts           POST /v1/voices/add and DELETE /v1/voices/{id}.
                       first line: if !flags.synthetic_voice || !probe.canUseInstantVoiceCloning → feature_blocked.
  src/index.ts         public surface: transcribe, mintScribeToken, probeKey, cloneVoice (gated), deleteVoice (gated).
```

The web app calls these from a server route or a job (`withActor` / `withJob`). The browser posts audio to that route or receives only a scribe token.

Suggested route split:

| Route | Auth | Body |
|---|---|---|
| `POST` transcribe | actor session, quota reserved | audio bytes or storage key. Response: transcript, no vendor key |
| `POST` scribe-token | actor session, quota reserved | `{ maxSessionDurationSeconds }`. Response: `{ token }` |
| `POST` clone | actor + `synthetic_voice` + consent + probe | refused while ADR 0005 holds |

Key env names belong in `.env.example` as names only. Do not add the secrets to the LLM router env list.

## Browser audio pipeline

No ElevenLabs script on the page for v1. Push-to-talk records locally. On release, the page uploads the clip and the server runs `scribe_v2`. The transcript is the user turn. `createRouter` writes the reply. Playback is original audio or device speech synthesis with the not-the-subject label.

```text
apps/web  (client components only)
  src/lib/audio/quality-worklet.js     same-origin processor
  src/lib/audio/recorder.ts            getUserMedia, meter, start/stop
  src/lib/audio/session.ts             IDLE / LISTENING / FINALIZING / THINKING / SPEAKING
```

Worklet sketch (quality meter + PCM16). The page computes RMS and peak. It does not send audio until the user releases the button.

```js
class CaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = [];
    this.hold = 2048;
  }
  process(inputs) {
    const ch = inputs[0]?.[0];
    if (!ch) return true;
    let sum = 0;
    let peak = 0;
    for (let i = 0; i < ch.length; i++) {
      const s = ch[i];
      sum += s * s;
      const a = s < 0 ? -s : s;
      if (a > peak) peak = a;
    }
    this.port.postMessage({
      type: "level",
      rms: Math.sqrt(sum / ch.length),
      peak,
    });
    this.buf.push(...ch);
    if (this.buf.length >= this.hold) {
      const pcm = new Int16Array(this.buf.length);
      for (let i = 0; i < this.buf.length; i++) {
        const s = Math.max(-1, Math.min(1, this.buf[i]));
        pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
      }
      this.port.postMessage({ type: "pcm", pcm }, [pcm.buffer]);
      this.buf = [];
    }
    return true;
  }
}
registerProcessor("posthumous-capture", CaptureProcessor);
```

Page behaviour to copy from the SDK, in our own files:

1. Call `getUserMedia` inside the pointer gesture. Constraints: `echoCancellation`, `noiseSuppression`, `autoGainControl`, `channelCount: { ideal: 1 }`. Add `voiceIsolation: true` only when `getSupportedConstraints()` lists it.
2. On iOS, request `deviceId` as `{ ideal }`. Unlock the `AudioContext` in that same gesture (1-frame buffer, `resume`).
3. Show the meter from worklet `rms` / `peak`. Warn under a quiet floor and over a clip floor. Do not upload silence.
4. Stop tracks, disconnect nodes, and `close()` the context on end, cancel, and `pagehide`.
5. Do not persist the raw mic stream (`microphone_raw_retention: disabled`). The upload is the utterance the user released, then the server deletes or stores it under the existing asset rules.
6. Session states follow BUILD §8. Barge-in increments a generation id and drops late audio. Disconnect does not reconnect by itself. The next press reauthorizes.

Realtime Scribe, if added later: the server mints the token; the page opens `wss://api.elevenlabs.io/v1/speech-to-text/realtime?model_id=scribe_v2_realtime&token=...&audio_format=pcm_16000&commit_strategy=manual` and sends `{ audio_base_64, sample_rate: 16000, commit: false }`. Commit on button release. The committed transcript goes to the router. The token never shares a socket with `xi-api-key`.

## Unknowns

- Live character-cost header names. This SDK does not name them.
- REST JSON shape for `voice_limit_reached` and account `quota_exceeded`. Classify after one sandbox error body.
- WebSocket TTS URL and query. Not present in 2.80.0.
- Whether free-tier keys accept `scribe_v2`, diarize, and realtime tokens. The subscription probe shows `tier` and `canUseInstantVoiceCloning`. It does not list STT model entitlement. Confirm with a probe call that does not log the key or the audio.
- Safari behaviour for `voiceIsolation` and for `AudioWorklet` on the oldest supported iOS. The SDK's own fallbacks are the ones listed above. They were not run here.
