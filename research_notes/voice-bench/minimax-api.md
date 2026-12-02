# MiniMax speech API: what the official docs say (read 2026-12-02)

Purpose: ADR 0009 amendment 1 approves MiniMax as a second clone and TTS provider for a head-to-head bench against Fish, especially for Vietnamese. No MiniMax key exists yet and the owner's accounts are free tier. No live call was made to build this adapter. Everything below comes from the public documentation, read through WebFetch and WebSearch on 2026-12-02. Where a fetched summary was ambiguous or contradicted another source, the item is marked **UNVERIFIED**. Re-read the live page before a paid run.

Base hosts: international `https://api.minimax.io` (used by every page below). China docs appear at `platform.minimax.cn` and show the same request shapes, per a search summary. The China API host is `https://api.minimaxi.com`. The adapter accepts only these two exact origins.

## Sources

| Topic | URL |
|---|---|
| T2A v2 HTTP | https://platform.minimax.io/docs/api-reference/speech-t2a-http |
| Voice clone | https://platform.minimax.io/docs/api-reference/voice-cloning-clone |
| File upload | https://platform.minimax.io/docs/api-reference/file-management-upload |
| Get voice (list) | https://platform.minimax.io/docs/api-reference/voice-management-get |
| Delete voice | https://platform.minimax.io/docs/api-reference/voice-management-delete |
| Error codes | https://platform.minimax.io/docs/api-reference/errorcode |
| Pay-as-you-go pricing | https://platform.minimax.io/docs/guides/pricing-paygo |
| Voice cloning intro (404 when fetched) | https://platform.minimax.io/docs/api-reference/voice-cloning-intro |
| Speech pricing (404 when fetched) | https://platform.minimax.io/docs/pricing/speech-price |

Secondary (third-party, not authoritative): https://ailistingtool.com/blog/minimax-audio-review, https://minimax-ai.chat/guide/minimax-voice-cloning-guide/, https://wavespeed.ai/blog/audio-and-voice-models/minimax-voice-clone-api/.

## Auth and GroupId

- `Authorization: Bearer <API key>` on every endpoint read.
- **GroupId: not required on the pages read.** The T2A page, voice clone, file upload and delete pages name only the bearer token. Third-party guides for older `api.minimaxi.chat` endpoints pass `GroupId` as a query parameter. **UNVERIFIED** for the current host. The adapter does not send GroupId. If a live probe returns `1004` with a token/group mismatch (error code 1004 wording in the error table), add `MINIMAX_GROUP_ID` then.

## File upload (cloning source)

- `POST https://api.minimax.io/v1/files/upload`, `multipart/form-data`.
- Fields (both required): `purpose` and `file`.
- `purpose` values include `voice_clone` ("For quick cloning of the original voice file (supports mp3, m4a, wav formats)") and `prompt_audio` (sample audio for clone prompt, mp3, m4a or wav).
- Response: `file.file_id`, `file.bytes`, `file.created_at`, `file.filename`, `file.purpose`, `base_resp`.
- **Type conflict:** the schema says `file_id` is int64, but the example shows a placeholder string. The adapter reads it as digits and sends it back as a bare JSON integer, so precision is kept.

## Voice clone

- `POST https://api.minimax.io/v1/voice_clone`, JSON, `Content-Type: application/json`.
- `file_id` (required): int64 from upload. Formats mp3, m4a, wav. "Duration 10 seconds to 5 minutes. Max 20 MB."
- `voice_id` (required): "Length 8 to 256. Must start with an English letter. Letters, digits, `-` and `_` only. Cannot end with `-` or `_`. Must be unique."
- `clone_prompt` (optional): `prompt_audio` (file_id of a sample under 8 seconds) and `prompt_text` (transcript that must match the audio and end with punctuation). "helps improve the similarity and stability of synthesized voice."
- `text` (optional preview, max 1000 characters). `model` is required when `text` is set. Model enum: `speech-2.8-hd`, `speech-2.8-turbo`, `speech-2.6-hd`, `speech-2.6-turbo`, `speech-02-hd`, `speech-02-turbo`, `speech-01-hd`, `speech-01-turbo`.
- `language_boost` (default null; about 40 languages plus `auto`).
- `text_validation` (expected transcript, max 200 characters). `accuracy` in [0, 1], default 0.7.
- `need_noise_reduction` (default false), `need_volume_normalization` (default false), `aigc_watermark` (default false).
- Response: `input_sensitive` (object in the schema, `false` in the example, **shape UNVERIFIED**), `demo_audio` (only when `text` and `model` are sent), `extra_info` (only with `text`), `base_resp`. The response does not list a `voice_id` field. The adapter keeps the id it sent.
- Retention: "If a cloned voice is not used within 7 days, the system will delete it." A later synthesis on that id can return not_found.
- Listing: a cloned voice appears in get_voice only after it has been used for synthesis once.
- Billing: "Preview requests are charged based on character count, consistent with T2A pricing." Clone-only billing is covered under pricing below.

## Voice listing and deletion

- `POST https://api.minimax.io/v1/get_voice`, body `{"voice_type": "system" | "voice_cloning" | "voice_generation" | "all"}`. Response arrays: `system_voice`, `voice_cloning`, `voice_generation`. `voice_cloning` items carry `voice_id`, `description`, `created_time`. No pagination documented.
- `POST https://api.minimax.io/v1/delete_voice`, body `{"voice_type": "voice_cloning" | "voice_generation", "voice_id": "..."}`. Response `voice_id`, `created_time`, `base_resp`. A deleted id cannot be reused. Deletion covers only ids from the Voice Clone and Voice Design APIs.
- **UNVERIFIED:** the page says `created_time` is `yyyy-mm-dd` but the example is a Unix-style number. The adapter ignores that field.

## Text to speech (T2A v2)

- `POST https://api.minimax.io/v1/t2a_v2`, JSON.
- Required: `model`, `text`. `text` must be under 10,000 characters. The page recommends streaming above 3,000. The adapter caps at 1,500 to match the memorial limit in this package.
- Model names on the page: `speech-2.8-hd`, `speech-2.8-turbo`, `speech-2.6-hd`, `speech-2.6-turbo`, `speech-02-hd`, `speech-02-turbo`, `speech-01-hd`, `speech-01-turbo`.
- `voice_setting`: `voice_id` (required); `speed` [0.5, 2] default 1.0; `vol` (0, 10] default 1.0; `pitch` [-12, 12] default 0; `emotion` (happy, sad, angry, fearful, disgusted, surprised, calm, fluent, whisper; whisper and fluent apply to speech-2.6 models only).
- `audio_setting`: `sample_rate` 8000, 16000, 22050, 24000, 32000, 44100; `bitrate` 32000, 64000, 128000, 256000 (mp3 only); `format` mp3 (default), pcm, flac, wav, pcmu_raw, pcmu_wav, opus; `channel` 1 or 2; `force_cbr` (streaming only).
- `language_boost`: default null. Enumerated values include `Vietnamese`, `English`, `Chinese`, `Chinese,Yue`, `Japanese`, `Korean`, and `auto` ("If the language type is unknown, set to `auto`").
- `pronunciation_dict.tone`: `original/replacement` pairs, e.g. `resume/(rɪˈzjuːm)`.
- `output_format`: `hex` (default) or `url`. "Only effective in non-streaming scenarios. In streaming, only `hex` is supported." "Returned url is valid for 24 hours." The adapter sends `hex`.
- `stream` default false. Streaming uses the same endpoint with `stream: true` and SSE. Chunks carry `data.status` (1 synthesising, 2 completed). The adapter does **not** implement streaming yet.
- Response: `data.audio` is hex. "with a format consistent with the output format specified in the request." `data.status` 2 when complete. `extra_info`: `audio_length` (ms), `audio_sample_rate`, `audio_size` (bytes), `bitrate`, `audio_format`, `audio_channel`, `usage_characters`. `trace_id`. `base_resp`.
- Decoding: the page gives no sample code. The adapter decodes two hex digits per byte and checks `audio_size` where present.

## Error codes (base_resp.status_code)

Errors can arrive in HTTP 200 bodies, so the adapter checks `base_resp` on every JSON response. Selected rows from the error table (paraphrased by the summariser):

| Code | Meaning | Adapter class |
|---|---|---|
| 0 | success | |
| 1000 | unknown error | provider_error, retry |
| 1001 | timeout | timeout, retry |
| 1002 | rate limit reached | rate_limited, retry |
| 1004 | not authorised, token/group mismatch | auth |
| 1008 | insufficient balance | quota (typed, not retried) |
| 1026 / 1027 | input or output flagged sensitive | invalid_request |
| 1039 | token limit | rate_limited, retry |
| 1041 / 1045 | connection or concurrency limit | rate_limited, retry |
| 1042 | too many invisible or illegal characters | invalid_request |
| 1043 | ASR similarity check failed | invalid_audio |
| 1044 | clone prompt similarity check failed | invalid_audio |
| 1046 | prompt rejected by identity policy | invalid_request |
| 2013 | invalid parameters | invalid_request |
| 20132 | invalid samples or voice_id | invalid_audio |
| 2022 | model does not exist or no access | capability |
| 2037 | voice duration too short or too long | invalid_audio |
| 2038 | voice cloning forbidden until identity verification is complete | capability |
| 2039 | duplicate voice_id | invalid_request |
| 2042 | no access to this voice_id | not_found |
| 2046 | token growth limit | rate_limited, retry |
| 2048 | prompt audio too long (under 8 s) | invalid_audio |
| 2049 | invalid API key | auth |
| 2051 | audio quality check failed | invalid_audio |
| 2052 | insufficient voice slots | capability |
| 2053 | insufficient credit | quota |
| 2054 | voice_id does not exist | not_found |
| 2056 | usage limit exceeded | quota |
| 2062 | M Plan rate limit reached | rate_limited, retry |
| 2064 | server cluster under high load | provider_error, retry |
| 2066 | request timed out during processing | timeout, retry |
| 2067 | usage limit reached, automatic credit off | quota |
| 2160 | speech recognition temporarily unavailable | provider_error, retry |

Other codes that appeared in the fetched pages: 1013 (internal service error, clone page), 2038 (clone page, same as above). The error table does not list 1013; the adapter treats it as provider_error, retry.

Note: the summariser paraphrased this table, so treat the wording as approximate and the codes as the source of truth.

## Pricing and free tier

Official pay-as-you-go page (fetched 2026-12-02; the page shows no effective date for speech prices):

| Model | USD per million characters (sync T2A, and async) |
|---|---|
| speech-2.8-hd | 100 |
| speech-2.8-turbo | 60 |
| speech-2.6-hd, speech-02-hd | 100 |
| speech-2.6-turbo, speech-02-turbo | 60 |

- **Voice Design:** $3 per voice, charged on first use for synthesis. Preview synthesis is billed at $60 per million characters.
- **Rapid Voice Cloning:** **$1.50 per voice**, "Charged when the cloned voice is first used for synthesis, not at cloning time." Preview characters are billed at the chosen preview model's rate.
- **Free quota for speech:** the official page states none. Its only "free" mentions concern video and image tasks.

Third-party sources (not official, conflicting): one says the free plan gives 10,000 credits a month, about 12 minutes of HD audio and 3 voice slots, with commercial use limited to content made in the free period. Another says 4,000 credits a day and no commercial licence. **UNVERIFIED.** Both agree on three voice slots. Check the account's billing page before the bench.

Consequences for the bench: each clone costs $1.50 once it is used for synthesis, and every probe line is billed by character. A free account with no balance returns 1008 or 2053 (typed quota error).

## Consent and verification for cloning

- Official error table: **2038** "Voice cloning forbidden until identity verification is complete". The fix is individual or business verification under Account Management > Account Info. Clone requests fail until it is done.
- The clone endpoint documents no consent field and no consent step. Third-party guides say MiniMax's audio terms require the speaker's authorisation when a voice is cloned. **UNVERIFIED.** Terms were not read directly.
- Under ADR 0009 amendment 1, bench clones use only the owner's test subjects and a consented speaker, labelled `pr-test-` or `bench-`. Clones are kept until the owner asks for deletion (ADR 0009, section 6).

## Not verified (open items for the first paid run)

1. Whether the clone endpoint returns `voice_id` in its response (the adapter does not rely on it).
2. The exact shape of `input_sensitive` in the clone response (object in the schema, `false` in the example). The adapter fails closed on `true` or a non-zero `type`.
3. Whether GroupId is needed on the international host.
4. The streaming SSE format and chunk fields (not implemented).
5. The effective date and exact rates on the speech price page (fetch returned 404 for the URL named in the summary).
6. Whether clone-only (no synthesis) is billed. The official page says it is billed on first synthesis.
7. The free-tier allowance on a non-paying account.
