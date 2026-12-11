# Vercel Chat SDK and AI SDK 7 patterns for a grounded, citing, speaking memorial agent

Repo context: `ai` is pinned at 7.0.186 and `next` at 16.4.6 (package.json, grep of repo). Fetched docs summaries came via WebFetch (small-model summaries of the pages), so API names are as reported by those pages; items not confirmed are flagged "UNVERIFIED".

## 1. UI message parts, citation rendering, recommended citation patterns

### Takeaway
UIMessage parts are a typed union (text, reasoning, source-url, source-document, data-*, tool-*, file, step-start, plus new v7 kinds). `source-url`/`source-document` are native citation carriers but come from provider/tool sources. For a router-based, tool-less, schema-validated pipeline, the better fit is a custom typed `data-citation` part (or message metadata) written by your server after validating the schema output, with inline `[n]` markers rendered by your own component.

### Cited Findings
- Part types and fields: `text` {text, state?}; `reasoning` {text, id?, state?, providerMetadata?}; `source-url` {sourceId, url, title?, providerMetadata?}; `source-document` {sourceId, mediaType, title, filename?, providerMetadata?}; `data-*` {id?, data}; `tool-*` {toolCallId, state-dependent fields}; `file` {mediaType, filename?, url}; `step-start`. Also `custom` {kind, providerMetadata?} and experimental `steering-message` — [UIMessage reference](https://ai-sdk.dev/docs/reference/ai-sdk-core/ui-message)
- Tool part states: input-streaming, input-available, approval-requested, approval-responded, output-available, output-error — [UIMessage reference](https://ai-sdk.dev/docs/reference/ai-sdk-core/ui-message)
- v7 adds a `reasoning-file` part (update exhaustive switches); `isToolOrDynamicToolUIPart` removed in favour of `isToolUIPart`; user `image` parts deprecated for `file` — [Migration guide 7.0](https://app.unpkg.com/ai@7.0.90/files/docs/08-migration-guides/23-migration-guide-7-0.mdx)
- Sources are forwarded to the client only when `sendSources: true` is set on the UI stream conversion; `source-url` renders as link (fallback to `new URL(url).hostname` when no title); `source-document` renders title or sourceId label — [Chatbot guide](https://ai-sdk.dev/docs/ai-sdk-ui/chatbot)
- Data parts: server `writer.write({ type: 'data-<name>', id?, data, transient? })` inside `createUIMessageStream`; `createUIMessageStreamResponse` / `pipeUIMessageStreamToResponse` deliver it over SSE; same `id` reconciles (updates) an existing part (loading -> result); `transient: true` parts are not stored in history and only reach `onData`; typed via `UIMessage<METADATA, DATA_PARTS>` generics; `messageMetadata` in `toUIMessageStream` feeds `message.metadata` — [Streaming data](https://ai-sdk.dev/docs/ai-sdk-ui/streaming-data)
- Client `onData` fires on every data part; throwing inside it triggers `onError` and stops the message being appended — [Chatbot guide](https://ai-sdk.dev/docs/ai-sdk-ui/chatbot)
- v7: `sources`, `files`, `toolCalls`, `warnings` accumulate across all steps; `finalStep` gives last-step values; `fullStream` renamed `stream` (alias kept); response helpers on `streamText` result (`toUIMessageStreamResponse`, etc.) deprecated in favour of stateless `toUIMessageStream`, `createUIMessageStreamResponse`, `toTextStream`, `createTextStreamResponse`; request/response bodies excluded by default (opt in with `include`) — [Migration guide 7.0](https://app.unpkg.com/ai@7.0.90/files/docs/08-migration-guides/23-migration-guide-7-0.mdx)
- AI Elements "Inline Citation" recommended pattern: backend `streamObject` with a Zod schema {content, citations[{number,title,url,description?,quote?}]}; frontend `experimental_useObject`; split `content` on `[n]` markers and render `InlineCitation` > `InlineCitationCard` > `InlineCitationCardTrigger sources=[urls]` > carousel/`InlineCitationSource`/`InlineCitationQuote`. The page states there is no official Streamdown/Response support for inline citations, so manual parsing is the route — [AI Elements inline-citation](https://elements.ai-sdk.dev/components/inline-citation)
- Security caveat for persisted chats: v7 rejects system messages in `messages`/`prompt` by default; `allowSystemInMessages: true` is risky if users can edit messages — [Migration guide 7.0](https://app.unpkg.com/ai@7.0.90/files/docs/08-migration-guides/23-migration-guide-7-0.mdx)

### Inferences
- Invariant 4 (every claim cites approved evidence the viewer may see) maps cleanly to: model returns schema {segments:[{text, evidenceIds[]}]}; server validates ids against evidence the viewer is permitted to see; server emits `data-citation` parts (id = segment/evidence id, with title, date, snippet, visibility-checked) plus plain `text` parts. Do not rely on `source-url` since evidence is internal (stories/recordings), not URLs; `source-document` (sourceId, mediaType, title) could carry story ids but has no snippet/time-range field, so `data-*` is more expressive.
- Because the model has no tools (invariant 5), tool-* parts are unused; keep `tool-*` out of the typed UIMessage to simplify validation.
- Transient data parts suit non-persistent UI signals (e.g. "thinking", audio-ready); persistent `data-citation` parts suit anything that must survive reload.
- Streaming structured output with partial citations is risky: unvalidated ids could flash a citation before validation. Safer: stream text only after validation per sentence/segment, or emit citation parts only after server-side check.

### Gaps
- No official AI SDK doc found for rendering citations from custom (non-URL) evidence; the above is inference.
- Not verified: whether `UIMessage` v7 type exposes a built-in citation/annotation part beyond `custom`.

## 2. Resumable streams, persistence, regenerate/branching, stop, errors, optimistic UI

### Takeaway
Persist the full `UIMessage[]` yourself (the SDK gives `onEnd`, `validateUIMessages`, `consumeStream`), use `resume` + Redis `resumable-stream` for reconnects, and note that client `stop()` is only a disconnect: partial-text persistence and real cancellation need your own stop endpoint. Branching is not an SDK feature.

### Cited Findings
- Persistence: your own `createChat/loadChat/saveChat`; save in `toUIMessageStream({ stream, originalMessages, onEnd })` where `onEnd` receives full `UIMessage[]`; `createUIMessageStream({ execute, originalMessages, onEnd })` gives `responseMessage`; v7 renames `onFinish` to `onEnd` and `onStepFinish` to `onStepEnd` — [Message persistence](https://ai-sdk.dev/docs/ai-sdk-ui/chatbot-message-persistence); [Migration 7.0](https://app.unpkg.com/ai@7.0.90/files/docs/08-migration-guides/23-migration-guide-7-0.mdx)
- `result.consumeStream()` (not awaited) removes backpressure so `onEnd` still fires if the client disconnects — [Message persistence](https://ai-sdk.dev/docs/ai-sdk-ui/chatbot-message-persistence)
- `validateUIMessages({ messages, tools?, dataSchemas?, metadataSchema? })` throws `TypeValidationError` on mismatch; `safeValidateUIMessages` exists; validate stored messages containing data/metadata parts on load — [Message persistence](https://ai-sdk.dev/docs/ai-sdk-ui/chatbot-message-persistence)
- Storage caveats: use order-preserving column types (Postgres `json`/`text`, not `jsonb`) for prompt-cache hits; keep client-generated user message ids; `createIdGenerator({prefix,size})` / `generateMessageId` only affect assistant messages; validate chat ids against path traversal; `await convertToModelMessages(messages)` — [Message persistence](https://ai-sdk.dev/docs/ai-sdk-ui/chatbot-message-persistence)
- Client can send only the last message via `DefaultChatTransport({ prepareSendMessagesRequest({ messages, id }) })` — [Message persistence](https://ai-sdk.dev/docs/ai-sdk-ui/chatbot-message-persistence)
- Resumable streams: `useChat({ resume: true })` GETs `/api/chat/[id]/stream` on mount; server uses `createUIMessageStreamResponse({ stream, consumeSseStream })`, `createResumableStreamContext({ waitUntil: after })` from `resumable-stream` (`createNewResumableStream`, `resumeExistingStream`), `UI_MESSAGE_STREAM_HEADERS`, returns 204 when none active; transport options `prepareReconnectToStreamRequest`, `resumeStreamIsReplay` (default true) — [Resume streams](https://ai-sdk.dev/docs/ai-sdk-ui/chatbot-resume-streams)
- Resume caveats: `stop()`/refresh/tab close only close the HTTP connection and generation continues; explicit stop needs your own endpoint (docs example `POST /api/chat/[id]/stop`) that persists the partial assistant message, cancels producer work and clears `activeStreamId` if it still matches; do not call it from route cleanup; avoid auto-reconnect after stop; clear `activeStreamId` on new stream; streams expire; reload loses streaming state so use full replay; auth required for create and resume; persist snapshots as insert/merge so an older client message cannot overwrite a newer one; chat ids `.`/`..` rejected — [Resume streams](https://ai-sdk.dev/docs/ai-sdk-ui/chatbot-resume-streams)
- `useChat` returns `status` (submitted, streaming, ready, error), `stop`, `regenerate({ messageId?, headers?, body?, metadata? })` (last assistant message or a specific one), `resumeStream`, `clearError`, `setMessages`, `error`; options `onError`, `onFinish` (`isAbort`, `isDisconnect`, `isError`, `message`, `messages`, `finishReason`), `sendAutomaticallyWhen`, `throttle` (ms, React/Vue; docs say `throttle` not `experimental_throttle`) — [useChat reference](https://ai-sdk.dev/docs/reference/ai-sdk-ui/use-chat); [Chatbot guide](https://ai-sdk.dev/docs/ai-sdk-ui/chatbot)
- Error text: show generic message client-side; server `toUIMessageStream` accepts `onError` to control what error text is sent — [Chatbot guide](https://ai-sdk.dev/docs/ai-sdk-ui/chatbot)
- v7 `streamText` timeouts: total, per-step, per-chunk (`chunkMs`), per-tool; abort raises `TimeoutError` and reason propagates through UI protocols — [AI SDK 7 blog](https://vercel.com/blog/ai-sdk-7)

### Inferences
- Branching/versions of a regenerated answer: SDK only replaces the last message (or a chosen `messageId`); keep a `parent_message_id` tree in your DB and use `setMessages` / `prepareSendMessagesRequest` to send the active branch. Not an SDK primitive (no doc found).
- Partial-text on stop: `onFinish({isAbort})` on the client and the custom stop endpoint on the server give partial text; mark such messages "interrupted" and do not cite or speak unfinished segments.
- Optimistic UI: `useChat` appends the user message immediately and sets `status: 'submitted'`; ids from `useChat` are kept on save so server and client reconcile. For memorial use, avoid optimistic display of any claim before validated citations arrive.
- Content-free logging (invariant 7): `onEnd`/`onError` handlers must not log message content; persistence in your own DB is permitted, logs/Redis are not. Note the `resumable-stream` package stores stream chunks in Redis, which conflicts with invariant 7 ("No subject content ... in Redis"). Either skip resumable streams, or keep resume buffers off Redis (e.g. replay from DB), or get an ADR exemption.

### Gaps
- `resumeStream()` signature not documented on the fetched page beyond the reference listing.
- Exact `clearError` semantics only from the reference listing.
- Docs found no branching guidance.

## 3. Vercel Chat SDK (chat-sdk) and messaging channels

### Takeaway
Chat SDK is a TypeScript library for one bot codebase across chat platforms via adapters, with a `Chat` class, threads, subscriptions, cards/modals, streaming replies and pluggable state. A WhatsApp, Messenger, Twilio SMS and Zalo adapter exist (Zalo community-tier), so a memorial agent could be offered through messaging, but this is a separate product/compliance decision (text only; voice-note handling and AI-label rules differ).

### Cited Findings
- Description: "a unified SDK for building chat bots across Slack, Microsoft Teams, Google Chat, Discord, Telegram, and more"; core parts are `Chat` (routes events), adapters (webhooks, formatting, platform APIs), state (thread subscriptions, distributed locking); handlers for mentions, messages, reactions, buttons, slash commands, modals; JSX cards; streaming LLM responses into one message; Redis state and dedup for serverless; example `new Chat({ userName, adapters, state })`, `bot.onNewMention`, `thread.subscribe()`, `thread.post()`; docs updated 2026-12-03; no version number stated — [Chat SDK docs](https://chat-sdk.dev/docs)
- Adapter tiers: Official (Vercel, `@chat-adapter/*` scope), Vendor-official, Community; `@chat-adapter/catalog` lists capabilities; feature matrix at /docs/platform-adapters — [Adapters docs](https://chat-sdk.dev/docs/adapters)
- Channels (from llms.txt summary): WhatsApp Business Cloud (Official), Messenger (Official), Twilio SMS (Official), Telegram (Official), Zalo (Community), plus vendor/community WhatsApp options (Kapso, Wati, Baileys, Zaileys, whatsapp-web.js) and multi-channel (Novu, Zernio, Photon etc.) — [Chat SDK llms.txt](https://chat-sdk.dev/llms.txt)

### Inferences
- Zalo is community-maintained: treat as a higher-risk dependency; check Zalo OA API terms for AI bots (UNVERIFIED).
- Community WhatsApp adapters (Baileys, whatsapp-web.js) are unofficial-protocol libraries; use only the official Business Cloud adapter for a sensitive product (policy risk is my inference, not sourced).
- The "same grounded pipeline": adapter handlers call your own router/retrieval/validation service and return plain text with citation footnotes (`[1] Story title, date`) since cards are platform-dependent. Voice notes would need `transcribe` inbound and a platform-specific audio send path (adapter audio support UNVERIFIED).
- Each channel adds identity/authorisation questions (viewer permissions, invariant 4 "viewer may see") and retention in third-party platforms (invariant 7 and compliance ADR 0007 AI label requirement): phone number-based identity cannot easily prove viewer rights. Needs `withActor` mapping per channel.
- Chat SDK's Redis state for thread subscriptions may hold message-related data; check against invariant 7 before use.

### Gaps
- Package names, streaming support per adapter, audio/voice-note support and media limits per adapter not verified (catalog page not fetched).
- No Chat SDK version or stability label found.
- WhatsApp Business policy for AI chatbots and Zalo terms not researched.

## 4. Telemetry, evals, AI Gateway

### Takeaway
v7 telemetry is registered once (`registerTelemetry(new OpenTelemetry())` from `@ai-sdk/otel`), is on by default once registered, and per-call `telemetry` options `isEnabled`, `recordInputs`, `recordOutputs` control content. AI Gateway defaults to zero retention of prompts/responses, can enforce ZDR-verified providers per request, and offers fallbacks and budgets. Your own router bypasses some of this; treat these as options if the router calls the Gateway.

### Cited Findings
- `experimental_telemetry` renamed `telemetry` (old name deprecated alias); OTel moved to `@ai-sdk/otel`; telemetry on by default once an integration is registered; `isEnabled: false` per call; `tracer` option moved to `OpenTelemetry` constructor — [Migration 7.0](https://app.unpkg.com/ai@7.0.90/files/docs/08-migration-guides/23-migration-guide-7-0.mdx)
- `recordInputs`/`recordOutputs` default true; set false to keep content from integrations; raw provider bodies and provider metadata are dropped when either is off; duration metrics unaffected; spans `invoke_agent {modelId}`, `step {n}`, `chat {modelId}`, `execute_tool {name}`, plus embeddings, reranking, speech, transcription; `LegacyOpenTelemetry` emits `ai.*` spans; custom `Telemetry` interface via `telemetry.integrations` (per-call replaces global); Node `ai:telemetry` tracing channel — [Telemetry docs](https://ai-sdk.dev/docs/ai-sdk-core/telemetry)
- Listed integrations: Datadog, Langfuse, Braintrust, Raindrop, Sentry, Laminar, LangSmith; `result.finalStep` stats `responseTimeMs`, `outputTokensPerSecond`, `timeToFirstOutputMs` — [AI SDK 7 blog](https://vercel.com/blog/ai-sdk-7)
- Speech/transcription telemetry excludes raw audio; `recordInputs/recordOutputs: false` excludes sensitive fields — [Speech](https://ai-sdk.dev/docs/ai-sdk-core/speech); [Transcription](https://ai-sdk.dev/docs/ai-sdk-core/transcription)
- AI Gateway: ZDR is default ("permanently deletes your prompts and responses after requests complete"); per-request `providerOptions: { gateway: { zeroDataRetention: true } }` routes only to providers with verified ZDR agreements; also Disallow Prompt Training, Provider/Model Allowlist (Pro/Enterprise), Provider Headquarters — [Gateway security](https://vercel.com/docs/ai-gateway/security-and-compliance)
- Gateway: request logs (model, provider attempts, latency, tokens, status, cost), budgets per team/project/key/member (rejects with HTTP 402 after exceeding; applies to Vercel-key spend, BYOK metered separately but 402 still applies), provider and model fallbacks, `caching: 'auto'`, BYOK, soft-cap semantics — [Gateway overview](https://vercel.com/docs/ai-gateway)
- Evals: no AI SDK 7 evals primitive found in fetched pages; only integrations with eval/observability vendors (above).

### Inferences
- For invariant 7: register telemetry with `recordInputs: false, recordOutputs: false` (or a custom integration that only records metrics, ids, latency, token usage, schema-pass/fail, citation counts); Gateway request logs record metadata (not content by default per ZDR statement, though this is only inferred from "deletes prompts and responses"). Verify what Gateway "request logs" store before use (UNVERIFIED).
- The repo's `@ai-sdk/openai-compatible` dependency suggests the router calls providers directly, so Gateway features (fallback, budget) only apply if routed through it; existing router already owns fallback logic.
- Budgets align with the "free tier" memory constraint only if using Gateway-billed keys; BYOK spend is not capped by Gateway budgets (but still gets 402 after budget exceeded).

### Gaps
- `registerTelemetry` exact signature and whether `recordInputs:false` can be set globally not confirmed (docs say per-call `telemetry`).
- No evals API found; Gateway ZDR provider list not fetched.

## 5. Voice: transcription, speech, realtime, caption/audio sync

### Takeaway
AI SDK 7 has stable `transcribe` and `generateSpeech` (the `experimental_` prefix dropped), experimental `experimental_streamSpeech` and `streamTranscription`, and experimental realtime (`experimental_useRealtime`). None of the fetched docs provide word-level alignment for speech output, so caption/audio sync must be built by the app.

### Cited Findings
- `generateSpeech({ model, text, voice, providerOptions, abortSignal, headers, telemetry })` returns `audio.uint8Array`/`audio.base64`, `warnings`; error `AI_NoSpeechGeneratedError`; providers include OpenAI, ElevenLabs, Google, Azure Speech, Mistral, Hume, xAI, Cartesia, Deepgram, Fish Audio, AssemblyAI; no word timestamps/alignment mentioned — [Speech](https://ai-sdk.dev/docs/ai-sdk-core/speech)
- `experimental_streamSpeech`: `text` can be a string, stream of text deltas, or text parts (per-part `voice`); returns `audioStream` and `fullStream` (per-chunk metadata such as `audioFormat`); provider error parts are non-fatal via `onError` — [Speech](https://ai-sdk.dev/docs/ai-sdk-core/speech)
- `transcribe({ model, audio, timestampGranularities: ['word','segment'], providerOptions, download, abortSignal, headers, telemetry })` returns `text`, `segments`, `words`, `language`, `durationInSeconds`, `warnings`; AI Gateway does not forward the shared timing option (use `providerOptions`/direct provider) — [Transcription](https://ai-sdk.dev/docs/ai-sdk-core/transcription)
- `streamTranscription`: needs `inputAudioFormat` (e.g. `{ type: 'audio/pcm', rate: 24000 }`); `fullStream` emits `transcript-delta`, `transcript-partial`, `transcript-final`; models include OpenAI `gpt-realtime-whisper`, Cartesia `ink-2`, ElevenLabs `scribe_v2_realtime`, Deepgram `nova-3`/`flux-general-en` — [Transcription](https://ai-sdk.dev/docs/ai-sdk-core/transcription)
- Realtime (experimental): provider-agnostic WebSocket sessions, server-minted ephemeral tokens, `experimental_useRealtime` from `@ai-sdk/react` returns `UIMessage[]`, providers OpenAI/Google/xAI, Gateway `gateway.experimental_realtime()` — [AI SDK 7 blog](https://vercel.com/blog/ai-sdk-7); [Realtime docs](https://ai-sdk.dev/docs/ai-sdk-core/realtime) (search result only; page not fetched)
- Renames: `experimental_transcribe` -> `transcribe`, `experimental_generateSpeech` -> `generateSpeech` — [Migration 7.0](https://app.unpkg.com/ai@7.0.90/files/docs/08-migration-guides/23-migration-guide-7-0.mdx)

### Inferences
- Realtime speech-to-speech sessions bypass your router, retrieval and schema validation, so they cannot satisfy invariants 4 and 5; they conflict with the cascade architecture in memory. Use cascade: `transcribe`/`streamTranscription` -> router -> validated segments -> TTS.
- Caption/audio sync pattern: speak per validated segment (sentence + its citation ids); emit a `data-segment` part {id, text, citationIds, audioState} with same-`id` reconciliation as TTS chunks arrive (queued -> playing -> done); highlight the caption and citation chip from the `<audio>`/MediaSource `timeupdate` or a per-segment playback event; if the provider returns no alignment, use per-segment boundaries (sentence granularity) rather than word-level. Honest note: word-level highlight requires a provider with alignment data, not found in AI SDK docs.
- AI-label per playback (ADR 0007) can be a `data-audio` part or metadata per segment so every rendered player carries the label, enforced server-side.
- Stop/barge-in: `abortSignal` on speech calls plus stopping the audio queue; persist only text that was shown, and mark spoken-portion in metadata.

### Gaps
- Realtime pages and `experimental_useRealtime` reference not fetched directly; Gateway realtime docs only seen in search listing (model IDs vary across pages: gpt-realtime, gpt-realtime-2, gpt-live-1).
- Provider alignment/timestamp support for TTS (e.g. ElevenLabs with-timestamps) not verified here.
- Vietnamese voice quality/support for the listed providers not covered.
