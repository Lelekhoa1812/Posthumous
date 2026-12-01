# Provider probe

Probed at 2026-12-01T00:10:32.216Z.
Each call is a real request with max_tokens 16, sent one at a time.
Keys are named by the first 8 hex characters of their SHA-256 fingerprint.
Unindexed GEMINI_API_KEY and OPENAI_API_KEY are not used as Gemini or OpenAI.

Unindexed GEMINI_API_KEY: same_as_DEEPSEEK_API_KEY.
Unindexed OPENAI_API_KEY: same_as_DEEPSEEK_API_KEY.

Speech sample: say, 59880 bytes.

## Summary

| Provider | Keys | Fast chat | Quality chat | Structured | Embeddings | Rerank | ASR | TTS | Stream TTFT | Notable errors |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| nim | 6/6 | poolside/laguna-xs-2.1 (338 ms) | nvidia/nemotron-3-ultra-550b-a55b (text 200, 521 ms) | yes (poolside/laguna-xs-2.1) | nvidia/nemotron-3.5-embed-8b (4096d, https://integrate.api.nvidia.com/v1/embeddings) | nvidia/nemotron-3.5-rerank-8b | no (404) | no (n/a) | 452 ms | asr 404 POST /audio/transcriptions returned 404. No ASR model is in the catalogue.; retired embed models 410 llama-3.2-nv-embedqa, nv-embedqa-e5-v5, and baai/bge-m3 are end of life. |
| gemini | 4/6 | gemini-3.5-flash-lite (481 ms) | gemini-3.5-flash (no text 200, 547 ms) | no (200) | gemini-embedding-001 (3072d, native embedContent) | — | gemini-3.5-transcribe | gemini-2.5-flash-preview-tts 136890b | 821 ms | key GEMINI_API_KEY_2 403 [{ "error": { "code": 403, "message": "The Gemini API free tier is not available for this project. To use the Gemini API, please set up billing to upgrade to the paid tier at https://aistudio.goo |
| matilda | 6/6 | matilda (383 ms) | matilda (text 200, 383 ms) | yes (matilda) | none | — | — | — | 353 ms | — |
| openrouter | 4/6 | baidu/ernie-5.5-flash-preview:free (733 ms) | nvidia/nemotron-3-ultra-550b-a55b:free (no text 200, 760 ms) | — | none | — | — | — | 1015 ms | gemma free models 429 Provider returned error; reasoning models 200 finish length; visible content empty at 16 tokens because reasoning is mandatory; OPEN_ROUTER_API_KEY_5 429 Provider returned error |
| freerouter | 1/1 | fr-fast (10253 ms) | fr-quality (no text 200, 4640 ms) | — | google/gemini-embedding-001 (3072d, https://free-router-olive.vercel.app/v1/embeddings) | — | — | — | 4220 ms | quality 200 empty content |
| deepseek | 0/1 | deepseek-chat (null ms) | — | — | none | — | — | — | — | models 401 Authentication Fails, Your api key: [redacted] is invalid (request_id: 036f90de-1d6d-4175-9c73-88b9ca1f6ca6); key DEEPSEEK_API_KEY 401 Authentication Fails, Your api key: [redacted] is invalid (request_id: 1dc |
| anthropic | 1/1 | claude-haiku-5-5 (887 ms) | claude-sonnet-5-5 (text 200, 1358 ms) | yes (claude-haiku-5-5) | none | — | — | — | 869 ms | — |

Fast and quality models are the shortlist picks that answered, not a full bake-off.
A key counts as working only when HTTP 200 returns visible text. HTTP 429 is a limit, not a dead key.
NIM auth is the chat call. GET /models is the catalogue only.

## nim

Base: `https://integrate.api.nvidia.com/v1`.

| Slot | Fingerprint | Status | Latency | Model | Result |
| --- | --- | --- | --- | --- | --- |
| NVIDIA_NIM_API_KEY_1 | 0331ded5 | 200 | 338 ms | poolside/laguna-xs-2.1 | ok |
| NVIDIA_NIM_API_KEY_2 | 6d68fcfd | 200 | 542 ms | poolside/laguna-xs-2.1 | ok |
| NVIDIA_NIM_API_KEY_3 | 0bd1c03e | 200 | 352 ms | poolside/laguna-xs-2.1 | ok |
| NVIDIA_NIM_API_KEY_4 | 502b5d8c | 200 | 365 ms | poolside/laguna-xs-2.1 | ok |
| NVIDIA_NIM_API_KEY_5 | e2149f95 | 200 | 356 ms | poolside/laguna-xs-2.1 | ok |
| NVIDIA_NIM_API_KEY_6 | f57eaf0c | 200 | 517 ms | poolside/laguna-xs-2.1 | ok |

Catalogue total 30. Chat 23. Embedding 7. Rerank 1. ASR 0. TTS 0. Vision 2.

### NIM embedding ids

- `nvidia/embed-qa-4`
- `nvidia/llama-3.2-nemoretriever-1b-vlm-embed-v1`
- `nvidia/llama-3.2-nv-embedqa-1b-v1`
- `nvidia/nemotron-3.5-embed-1b`
- `nvidia/nemotron-3.5-embed-8b`
- `nvidia/nv-embedqa-mistral-7b-v2`
- `snowflake/arctic-embed-l`

### NIM rerank ids

- `nvidia/nemotron-3.5-rerank-8b`

### NIM ASR ids

None.

### NIM TTS ids

None.

### NIM vision ids

- `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning`
- `nvidia/nemotron-3.5-super-vl-120b-a12b`

Embeddings:

- `nvidia/llama-3.2-nv-embedqa-1b-v1` https://integrate.api.nvidia.com/v1/embeddings status 404 dim — input_type passage {"status":404,"title":"Not Found","detail":"Function 'b51e8011-e772-4c9a-8b02-618e99ae4467': Not found for account '[id]'"}
- `nvidia/llama-3.2-nv-embedqa-1b-v2` https://integrate.api.nvidia.com/v1/embeddings status 410 dim — input_type passage {"type":"about:blank","title":"Gone","status":410,"detail":"The model 'nvidia/llama-3.2-nv-embedqa-1b-v2' has reached its end of life on 2026-05-18T00:00:00Z and is no longer available."}
- `nvidia/nv-embedqa-e5-v5` https://integrate.api.nvidia.com/v1/embeddings status 410 dim — input_type passage {"type":"about:blank","title":"Gone","status":410,"detail":"The model 'nvidia/nv-embedqa-e5-v5' has reached its end of life on 2026-08-25T09:00:00Z and is no longer available."}
- `baai/bge-m3` https://integrate.api.nvidia.com/v1/embeddings status 410 dim — input_type passage {"type":"about:blank","title":"Gone","status":410,"detail":"The model 'baai/bge-m3' has reached its end of life on 2026-08-25T09:00:00Z and is no longer available."}
- `nvidia/nv-embedqa-mistral-7b-v2` https://integrate.api.nvidia.com/v1/embeddings status 404 dim — input_type passage {"status":404,"title":"Not Found","detail":"Function '6caf65cf-1c3a-4823-89a5-21b821640d99': Not found for account '[id]'"}
- `nvidia/nemotron-3.5-embed-8b` https://integrate.api.nvidia.com/v1/embeddings status 200 dim 4096 input_type passage
- `nvidia/nemotron-3.5-embed-1b` https://integrate.api.nvidia.com/v1/embeddings status 200 dim 2048 input_type passage
- `nvidia/embed-qa-4` https://integrate.api.nvidia.com/v1/embeddings status 404 dim — input_type passage {"status":404,"title":"Not Found","detail":"Function '09c64e32-2b65-4892-a285-2f585408d118': Not found for account '[id]'"}
- `snowflake/arctic-embed-l` https://integrate.api.nvidia.com/v1/embeddings status 404 dim — input_type passage {"status":404,"title":"Not Found","detail":"Function '1528a0ad-205a-46ac-a783-94e2372586a9': Not found for account '[id]'"}
- `nvidia/nemotron-3.5-embed-8b` https://integrate.api.nvidia.com/v1/embeddings status 200 dim 4096 input_type query

Rerank: working at `https://ai.api.nvidia.com/v1/retrieval/nvidia/nemotron-3.5-rerank-8b/reranking` model `nvidia/nemotron-3.5-rerank-8b` status 200 top 0.

ASR: status 404 model `whisper-1` endpoint `https://integrate.api.nvidia.com/v1/audio/transcriptions` ok false preview —.

TTS: status 0 model `—` ok false bytes — file —.

Streaming: status 200 model `poolside/laguna-xs-2.1` TTFT 452 ms. 

Structured output: ok true status 200 model `poolside/laguna-xs-2.1` value true. 

Structured output on the quality model: ok true status 200 model `nvidia/nemotron-3-ultra-550b-a55b` value true.

Rate-limit header names: none observed.

## gemini

Base: `https://generativelanguage.googleapis.com/v1beta/openai`.

| Slot | Fingerprint | Status | Latency | Model | Result |
| --- | --- | --- | --- | --- | --- |
| GEMINI_API_KEY_1 | 0fb5d093 | 200 | 621 ms | gemini-3.5-flash-lite | ok |
| GEMINI_API_KEY_2 | fa2f76ca | 403 | 162 ms | gemini-3.5-flash-lite | [{ "error": { "code": 403, "message": "The Gemini API free tier is not available for this project. To use the Gemini API, please set up billing to upgrade to the paid tier at https://aistudio.google.com/billing. For more |
| GEMINI_API_KEY_3 | 222f677f | 200 | 562 ms | gemini-3.5-flash-lite | ok |
| GEMINI_API_KEY_4 | d8964397 | 200 | 481 ms | gemini-3.5-flash-lite | ok |
| GEMINI_API_KEY_5 | f85571f6 | 401 | 121 ms | gemini-3.5-flash-lite | [{ "error": { "code": 401, "message": "The bound service account is deleted or disabled. The service account bound to the API key must be active.", "status": "UNAUTHENTICATED", "details": [ { "@type": "type.googleapis.co |
| GEMINI_API_KEY_6 | 1ec93e71 | 200 | 638 ms | gemini-3.5-flash-lite | ok |

Catalogue total 65.

### Gemini embedding models

- `gemini-embedding-001`
- `gemini-embedding-2-preview`
- `gemini-embedding-2`

### Gemini audio or TTS models

- `gemini-2.5-flash-preview-tts (tts)`
- `gemini-2.5-pro-preview-tts (tts)`
- `gemini-3.5-transcribe`
- `gemini-3.1-flash-tts-preview (tts)`
- `gemini-3.8-flash-tts (tts)`
- `gemini-3.8-flash-lite-tts (tts)`
- `gemini-3.5-transcribe-live`
- `gemini-2.5-flash-native-audio-latest`
- `gemini-2.5-flash-native-audio-preview-09-2025`
- `gemini-2.5-flash-native-audio-preview-12-2025`

### Gemini model ids

- `gemini-2.5-flash`
- `gemini-2.5-pro`
- `gemini-2.5-flash-preview-tts`
- `gemini-2.5-pro-preview-tts`
- `gemma-4-26b-a4b-it`
- `gemma-4-31b-it`
- `gemini-flash-latest`
- `gemini-flash-lite-latest`
- `gemini-pro-latest`
- `gemini-2.5-flash-lite`
- `gemini-2.5-flash-image`
- `gemini-3-flash-preview`
- `gemini-3.1-pro-preview`
- `gemini-3.1-pro-preview-customtools`
- `gemini-3.1-flash-lite-preview`
- `gemini-3.1-flash-lite`
- `gemini-3-pro-image-preview`
- `gemini-3-pro-image`
- `nano-banana-pro-preview`
- `gemini-3.1-flash-image-preview`
- `gemini-3.1-flash-image`
- `gemini-3.1-flash-lite-image`
- `gemini-nano-banana-2.1`
- `gemini-3.5-flash`
- `gemini-3.5-flash-lite`
- `gemini-omni-flash-preview`
- `gemini-omni-1.1-flash`
- `gemini-omni-1.2-flash`
- `gemini-3.5-transcribe`
- `gemini-3.6-flash`
- `gemini-3.7-flash`
- `gemini-3.8-flash`
- `gemini-4-argon`
- `gemini-4-carbon`
- `gemini-4-hydrogen`
- `gemini-4-neon`
- `lyria-3-clip-preview`
- `lyria-3-pro-preview`
- `lyria-3.5`
- `gemini-3.1-flash-tts-preview`
- `gemini-3.8-flash-tts`
- `gemini-3.8-flash-lite-tts`
- `gemini-robotics-er-2-preview`
- `gemini-2.5-computer-use-preview-10-2025`
- `antigravity-preview-05-2026`
- `antigravity-preview-09-2026`
- `antigravity-preview-latest`
- `deep-research-max-preview-04-2026`
- `deep-research-preview-04-2026`
- `gemini-embedding-001`
- `gemini-embedding-2-preview`
- `gemini-embedding-2`
- `aqa`
- `gemini-3.5-transcribe-live`
- `gemini-2.5-flash-native-audio-latest`
- `gemini-2.5-flash-native-audio-preview-09-2025`
- `gemini-2.5-flash-native-audio-preview-12-2025`
- `gemini-3.1-flash-live-preview`
- `gemini-3.8-live`
- `gemini-3.8-live-extended-thinking`
- `genie-4`
- `gemini-robotics-er-2-streaming-preview`
- `gemini-3.5-live-translate-preview`
- `lyria-realtime-exp`
- `gemini-decision-1`

Embeddings:

- `gemini-embedding-001` native embedContent status 200 dim 3072 input_type RETRIEVAL_DOCUMENT
- `gemini-embedding-001` openai /embeddings status 200 dim 3072 input_type —
- `gemini-embedding-2-preview` native embedContent status 200 dim 3072 input_type RETRIEVAL_DOCUMENT
- `gemini-embedding-2-preview` openai /embeddings status 200 dim 3072 input_type —

ASR: status 200 model `gemini-3.5-transcribe` endpoint `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-transcribe:generateContent` ok true preview Zingiao, hello world. Zingiao, hello world..

TTS: status 200 model `gemini-2.5-flash-preview-tts` ok true bytes 136890 file /Users/liamle/Downloads/projects/posthumous/scripts/.probe-out/tts-gemini.wav.

Streaming: status 200 model `gemini-3.5-flash-lite` TTFT 821 ms. 

Structured output: ok false status 200 model `gemini-3.5-flash-lite` value —. HTTP 200 but no visible JSON within 16 tokens. gemini-3.5-flash finish_reason was length.

Rate-limit header names: none observed.

## matilda

Base: `https://matilda.maincode.com/api/v1`.

| Slot | Fingerprint | Status | Latency | Model | Result |
| --- | --- | --- | --- | --- | --- |
| MATILDA_API_KEY_1 | 1d0f55ef | 200 | 1532 ms | matilda | ok |
| MATILDA_API_KEY_2 | fcdfa9df | 200 | 1278 ms | matilda | ok |
| MATILDA_API_KEY_3 | c89123ae | 200 | 566 ms | matilda | ok |
| MATILDA_API_KEY_4 | c0b9758e | 200 | 406 ms | matilda | ok |
| MATILDA_API_KEY_5 | fdd63ef1 | 200 | 1312 ms | matilda | ok |
| MATILDA_API_KEY_6 | de1ae297 | 200 | 383 ms | matilda | ok |

Catalogue total 1.

### matilda model ids

- `matilda`

Streaming: status 200 model `matilda` TTFT 353 ms. 

Structured output: ok true status 200 model `matilda` value true. 

Rate-limit header names: none observed.

## openrouter

Base: `https://openrouter.ai/api/v1`.

| Slot | Fingerprint | Status | Latency | Model | Result |
| --- | --- | --- | --- | --- | --- |
| OPEN_ROUTER_API_KEY_1 | bd87a5dd | 200 | 795 ms | baidu/ernie-5.5-flash-preview:free | no visible text within 16 tokens (finish length) |
| OPEN_ROUTER_API_KEY_2 | c98d19cd | 200 | 809 ms | baidu/ernie-5.5-flash-preview:free | ok |
| OPEN_ROUTER_API_KEY_3 | 79874a23 | 200 | 733 ms | baidu/ernie-5.5-flash-preview:free | ok |
| OPEN_ROUTER_API_KEY_4 | 3a12ad9a | 200 | 774 ms | baidu/ernie-5.5-flash-preview:free | ok |
| OPEN_ROUTER_API_KEY_5 | fb93a4db | 429 | 588 ms | baidu/ernie-5.5-flash-preview:free | Provider returned error |
| OPEN_ROUTER_API_KEY_6 | d3e065a0 | 200 | 879 ms | baidu/ernie-5.5-flash-preview:free | ok |

Catalogue total 437. Free 10. Embedding 0. Audio input 55. Audio output 4.

### OpenRouter :free models

- `baidu/ernie-5.5-flash-preview:free`
- `google/gemma-4-26b-a4b-it:free`
- `google/gemma-4-31b-it:free`
- `liquid/lfm-3-1.7b:free`
- `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free`
- `nvidia/nemotron-3-ultra-550b-a55b:free`
- `nvidia/nemotron-3.5-lightning:free`
- `nvidia/nemotron-3.5-super-vl:free`
- `particle-ai/particle-1:free`
- `recursive/flint-v1.0:free`

### OpenRouter embedding models

None.

### OpenRouter audio-input models

- `google/gemini-2.5-flash`
- `google/gemini-2.5-flash-lite`
- `google/gemini-2.5-pro`
- `google/gemini-2.5-pro-preview`
- `google/gemini-3-flash-preview`
- `google/gemini-3-flash-preview:batch`
- `google/gemini-3.1-flash-lite`
- `google/gemini-3.1-flash-lite-preview`
- `google/gemini-3.1-flash-lite:batch`
- `google/gemini-3.1-pro-preview`
- `google/gemini-3.1-pro-preview-customtools`
- `google/gemini-3.1-pro-preview:batch`
- `google/gemini-3.5-flash`
- `google/gemini-3.5-flash-lite`
- `google/gemini-3.5-flash-lite:batch`
- `google/gemini-3.5-flash:batch`
- `google/gemini-3.6-flash`
- `google/gemini-3.6-flash:batch`
- `google/gemini-3.7-flash`
- `google/gemini-3.7-flash:batch`
- `google/gemini-3.8-flash`
- `google/gemini-3.8-flash:batch`
- `google/gemini-4-argon`
- `google/gemini-4-argon:batch`
- `google/gemini-4-carbon`
- `google/gemini-4-carbon:batch`
- `google/gemini-4-hydrogen`
- `google/gemini-4-hydrogen:batch`
- `google/gemini-4-neon`
- `google/gemini-4-neon:batch`
- `meta/muse-ember`
- `meta/muse-spark-open`
- `meta/muse-wonder`
- `mistralai/voxtral-small-24b-2507`
- `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free`
- `openai/gpt-audio`
- `openai/gpt-audio-mini`
- `openrouter/auto`
- `openrouter/auto-beta`
- `openrouter/auto-code`
- `perceptron/perceptron-mk1.5`
- `qwen/qwen3.8-omni-flash`
- `thinkingmachines/inkling`
- `thinkingmachines/inkling-small`
- `thinkingmachines/inkling-small:batch`
- `typesafe/jev-router`
- `xiaomi/mimo-v2.6-flash`
- `xiaomi/mimo-v2.6-flash-mopd`
- `xiaomi/mimo-v2.6-pro`
- `xiaomi/mimo-v2.6-pro-ultraspeed`
- `~google/gemini-carbon-latest`
- `~google/gemini-flash-latest`
- `~google/gemini-hydrogen-latest`
- `~google/gemini-neon-latest`
- `~google/gemini-pro-latest`

Embeddings:

- `null` https://openrouter.ai/api/v1/embeddings status 0 dim — input_type — no :free embedding model in the catalogue

Streaming: status 200 model `baidu/ernie-5.5-flash-preview:free` TTFT 1015 ms. 

Rate-limit header names: none observed.

## freerouter

Base: `https://free-router-olive.vercel.app/v1`.

| Slot | Fingerprint | Status | Latency | Model | Result |
| --- | --- | --- | --- | --- | --- |
| FREEROUTE_API_KEY | 4dcc7511 | 200 | 10253 ms | fr-fast | ok |

Catalogue total 33.

### freerouter model ids

- `fr-fast`
- `fr-code`
- `fr-quality`
- `fr-vision`
- `fr-auto`
- `google/gemini-3.1-flash-lite-preview`
- `google/gemini-3.1-flash-lite`
- `google/gemini-3.5-flash`
- `google/gemini-3.5-flash-lite`
- `google/gemini-3.6-flash`
- `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b`
- `nvidia/nvidia/nemotron-3-ultra-550b-a55b`
- `nvidia/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning`
- `nvidia/poolside/laguna-xs-2.1`
- `openrouter/nvidia/nemotron-3.5-super-vl:free`
- `openrouter/dots-studio/dots-3-note-preview:free`
- `openrouter/cohere/north-mini-code:free`
- `openrouter/nvidia/nemotron-3-ultra-550b-a55b:free`
- `openrouter/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free`
- `matilda/matilda`
- `mistral/ministral-8b-2512`
- `mistral/ministral-14b-2512`
- `google/gemini-embedding-2`
- `google/gemini-embedding-2-preview`
- `google/gemini-embedding-001`
- `nvidia/nvidia/nemotron-3.5-embed-1b`
- `nvidia/nvidia/nemotron-3.5-embed-8b`
- `nvidia/nvidia/nemotron-3-embed-1b`
- `openrouter/nvidia/nemotron-3.5-embed-1b:free`
- `openrouter/nvidia/nemotron-3.5-embed-8b:free`
- `openrouter/nvidia/nemotron-3-embed-1b:free`
- `nvidia/nvidia/llama-nemotron-embed-vl-1b-v2`
- `openrouter/nvidia/llama-nemotron-embed-vl-1b-v2:free`

Embeddings:

- `google/gemini-embedding-001` https://free-router-olive.vercel.app/v1/embeddings status 200 dim 3072 input_type —

Streaming: status 200 model `fr-fast` TTFT 4220 ms. 

Rate-limit header names: none observed.

## deepseek

Base: `https://api.deepseek.com/v1`.

| Slot | Fingerprint | Status | Latency | Model | Result |
| --- | --- | --- | --- | --- | --- |
| DEEPSEEK_API_KEY | b7cdc839 | 401 | 207 ms | deepseek-chat | Authentication Fails, Your api key: [redacted] is invalid (request_id: 1dce5b2a-2142-468d-9a7a-13fa89d7307b) |

Catalogue total 0.

### deepseek model ids

None.

Rate-limit header names: none observed.

## anthropic

Base: `https://api.anthropic.com/v1`.

| Slot | Fingerprint | Status | Latency | Model | Result |
| --- | --- | --- | --- | --- | --- |
| ANTHROPIC_API_KEY | 49587623 | 200 | 887 ms | claude-haiku-5-5 | ok |

Catalogue total 14.

### anthropic model ids

- `claude-fable-5-2`
- `claude-haiku-5-5`
- `claude-sonnet-5-5`
- `claude-opus-5-5`
- `claude-fable-5-1`
- `claude-opus-5`
- `claude-sonnet-5`
- `claude-fable-5`
- `claude-opus-4-8`
- `claude-opus-4-7`
- `claude-sonnet-4-6`
- `claude-opus-4-6`
- `claude-opus-4-5-20251101`
- `claude-haiku-4-5-20251001`

Streaming: status 200 model `claude-haiku-5-5` TTFT 869 ms. 

Structured output: ok true status 200 model `claude-haiku-5-5` value true. 

Rate-limit header names: x-ratelimit-remaining-requests, x-ratelimit-remaining-tokens, x-ratelimit-requests, x-ratelimit-reset-requests, x-ratelimit-reset-tokens, x-ratelimit-tokens.

## Recommendation

Use NIM as the default writer. Use Gemini for embeddings, speech-to-text, and narration. Use Claude when the prose has to be stronger.

- (a) Claim extraction JSON: nvidia/nemotron-3-ultra-550b-a55b on NIM, with thinking off and strict json_schema. Fallback: poolside/laguna-xs-2.1 on NIM, then claude-haiku-5-5 on Anthropic compat, then matilda. Gemini accepted the schema and returned no complete JSON within 16 tokens. The DeepSeek key is invalid.
- (b) Answer planning: nvidia/nemotron-3-ultra-550b-a55b on NIM. Fallback: claude-sonnet-5-5, then gemini-3.5-flash-lite, then matilda, then FreeRouter fr-fast.
- (c) Claim verification: nvidia/nemotron-3-ultra-550b-a55b on NIM. Fallback: claude-sonnet-5-5, then matilda. gemini-3.1-pro-preview is the Gemini quality model, and this key returned 429 quota.
- (d) Style composition: claude-sonnet-5-5. Fallback: nvidia/nemotron-3-ultra-550b-a55b on NIM, then matilda, then gemini-3.5-flash-lite.
- (e) Embeddings EN/VI: gemini-embedding-001, 3072 dimensions, native embedContent or OpenAI-compat /embeddings. A Vietnamese sentence returned a vector. Fallback: nvidia/nemotron-3.5-embed-8b, 4096 dimensions, with input_type passage or query. Smaller NIM model: nvidia/nemotron-3.5-embed-1b, 2048 dimensions. Gateway fallback: FreeRouter google/gemini-embedding-001, 3072 dimensions. OpenRouter listed no embedding model.
- (f) Rerank: nvidia/nemotron-3.5-rerank-8b at https://ai.api.nvidia.com/v1/retrieval/nvidia/nemotron-3.5-rerank-8b/reranking. The Vietnamese query ranked the Hanoi passage first. No other provider exposed a working reranker. Older NIM rerank ids are retired.
- (g) ASR: gemini-3.5-transcribe via native generateContent. It transcribed the speech clip. NIM /audio/transcriptions returned 404. OpenRouter lists paid audio-input models and no :free audio model, so no free ASR call was made.
- (h) Generic narrator TTS: gemini-2.5-flash-preview-tts with a prebuilt voice. The clip is about 2.8 seconds. NIM has no TTS model in the catalogue.
