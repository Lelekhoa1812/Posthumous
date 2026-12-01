# ElevenLabs as the voice-cloning, TTS, and STT backend (December 2026)

Research date: 1 December 2026. Primary pages were fetched that day. Prices on `elevenlabs.io/pricing` were in a Black Friday / Cyber Monday sale that the page itself said ends on 1 December 2026. Regular prices below are the non-sale figures. This pass did not call the ElevenLabs API.

Product fit, stated once: Posthumous should clone with Instant Voice Cloning, keep its own LLM router, and call TTS and STT directly. Professional Voice Cloning cannot clone another person, including a deceased person. The Agents product can point at a custom LLM, but it owns the conversation loop. Six free keys cannot be pooled: the Prohibited Use Policy forbids multiple accounts used to abuse free plans, and it forbids commercial use on the free plan.

Hosts listed on the API reference: `https://api.elevenlabs.io` (default), `https://api.us.elevenlabs.io`, `https://api.eu.residency.elevenlabs.io`, `https://api.in.residency.elevenlabs.io`, `https://api.sg.residency.elevenlabs.io`. WebSocket hosts use the same names with `wss://`. Auth header is `xi-api-key`. Whether residency hosts are Enterprise-only was not confirmed on a primary residency page in this pass.

## Instant voice cloning (IVC): endpoint, samples, plans, and when the voice is usable

### Takeaway

IVC is `POST /v1/voices/add`. The free plan cannot use it. The cheapest plan that can is Starter, at USD 6 per month (USD 60 per year) with 30,000 credits. A successful create returns `voice_id` immediately; the voice is usable unless `requires_verification` is true.

### Cited Findings

- Endpoint: `POST https://api.elevenlabs.io/v1/voices/add`, `Content-Type: multipart/form-data`. SDK surface is `voices.ivc.create`. — [Create IVC voice](https://elevenlabs.io/docs/api-reference/voices/ivc/create); [Instant Voice Cloning quickstart](https://elevenlabs.io/docs/eleven-api/guides/how-to/voices/instant-voice-cloning)
- Required body fields: `name` (string), `files` (one or more audio files). Optional: `remove_background_noise` (boolean), `description` (string), `labels` (object). Label keys may be `language`, `accent`, `gender`, or `age`. — [Create IVC voice](https://elevenlabs.io/docs/api-reference/voices/ivc/create)
- `remove_background_noise`: "If set will remove background noise for voice samples using our audio isolation model. If the samples do not include background noise, it can make the quality worse." — [Create IVC voice](https://elevenlabs.io/docs/api-reference/voices/ivc/create)
- 200 response fields: `voice_id` (string, required), `requires_verification` (boolean, required), `library_voice_match` (object, optional, nullable). Example: `{ "voice_id": "c38kUX8pkfYO2kHyqfFy", "requires_verification": false }`. — [Create IVC voice](https://elevenlabs.io/docs/api-reference/voices/ivc/create)
- `library_voice_match` is set when samples match a protected Voice Library voice. Fields: `library_voice_id`, `public_owner_id`. The new voice then requires verification before use. Alternative: `POST /v1/voices/add/{public_user_id}/{voice_id}` to add the library voice instead. — [Create IVC voice](https://elevenlabs.io/docs/api-reference/voices/ivc/create)
- There is no consent boolean, no captcha field, and no processing-status field on this endpoint. The UI, not this body, asks the user to confirm rights. The product page says: "Name and label your voice clone, confirm that you have the right and consent to clone the voice, then click Save voice." — [Instant Voice Cloning](https://elevenlabs.io/docs/eleven-creative/voices/voice-cloning/instant-voice-cloning)
- App upload minimums: "each file must be at least 5 seconds long, and all your samples together must add up to at least 10 seconds." Recommended length: 1–2 minutes. Recommended format: "MP3, 192kbps or higher." — [What files do you accept for voice cloning?](https://elevenlabs.io/docs/help-center/product/voices/voice-cloning/what-files-do-you-accept-for-voice-cloning)
- Same help page: uncompressed WAV "usually do not improve clone quality, and they can cause problems with the upload process." Guidance: one speaker, no background noise, no room reverb, consistent volume and tone, no long silences. — [What files do you accept for voice cloning?](https://elevenlabs.io/docs/help-center/product/voices/voice-cloning/what-files-do-you-accept-for-voice-cloning)
- Product guide, which disagrees slightly on bitrate: "using MP3 at 128 kbps and above is advised. Higher bitrates don't have a significant impact." It also says avoid more than 3 minutes: more than 2–3 minutes "will yield little improvement and can, in some cases, even be detrimental." Sample count does not matter; total runtime does. Users have had good results at 30 seconds and worse results at 10 minutes. Target level: "between -23 dB and -18 dB RMS with a true peak of -3 dB." The clone copies speed, inflection, accent, breath, noise, and mouth clicks. — [Instant Voice Cloning](https://elevenlabs.io/docs/eleven-creative/voices/voice-cloning/instant-voice-cloning)
- Marketing page: "Clone any voice with 1-5 minutes of audio" and "Voice replica ready in seconds." — [AI Voice Cloning](https://elevenlabs.io/voice-cloning). A separate marketing page says "one to five minutes" and "in seconds," available on Starter and above. — [Clone your voice](https://join.elevenlabs.io/voice-cloning)
- "Cloning is only available on the Starter tier and above. The free plan offers three custom voice slots that you can use to create voices with our Voice Design tool." — [Billing](https://elevenlabs.io/docs/overview/administration/billing)
- Custom voice slots (My Voices), not the same quota as PVC slots: Free 3, Starter 10, Creator 30, Pro 160, Scale 660, Business 660. Library voices do not use a custom slot. Default and legacy voices cannot be deleted and do not use a slot. — [How many voice slots do I get per tier](https://elevenlabs.io/docs/help-center/account/general/how-many-voice-slots-do-i-get-per-tier-and-how-can-i-increase-it)
- Monthly voice-operation quota (adding and editing voices): Free 55, Starter 65, Creator 95, Pro 290, Scale 1040, Business 1040. Resets each billing cycle. — [How many voice slots do I get per tier](https://elevenlabs.io/docs/help-center/account/general/how-many-voice-slots-do-i-get-per-tier-and-how-can-i-increase-it)
- Regular plan prices, excluding tax. Annual billing is described as two months free: Starter USD 6/month or USD 60/year (USD 5/month); Creator USD 22/month or USD 220/year (USD 18.33/month); Pro USD 99/month or USD 990/year (USD 82.50/month); Scale USD 299/month or USD 2,990/year (USD 249.17/month); Business USD 990/month or USD 9,900/year (USD 825/month). The sale price on that page (Creator USD 99 for the first year; Pro up to 55% off) ends 1 December 2026. — [Pricing](https://elevenlabs.io/pricing)
- Credit quotas stated on ElevenLabs pages: Free 10,000/month. Starter 30,000. Creator 121,000. Pro 600,000. Scale 1,800,000. Business 6,000,000. — Free and Pro: [Pricing](https://elevenlabs.io/pricing). Starter 30k and Creator 121k: [Clone your voice](https://join.elevenlabs.io/voice-cloning). Scale 1,800,000 and Business 6,000,000: [Pricing](https://elevenlabs.io/pricing) (FAQ extract: "Scale ($299 per month, 1,800,000 credits)" and "Business ($990, 6,000,000 credits)").
- Pay-as-you-go exists. "ElevenLabs offers two ways to pay for usage: Subscription plans … [and] Pay As You Go: Prepay for usage in advance, with or without a paid subscription." PAYG credits last 12 months and are used after the monthly quota. PAYG is not available on Enterprise or legacy subscriptions. On current self-serve plans, PAYG replaced usage-based billing. Legacy Creator, Pro, Scale, and Business, plus Enterprise, can still enable usage-based billing, billed at cycle end or immediately if charges exceed twice the subscription fee. If the plan changes, PAYG balance is adjusted because credits are stored as a dollar value and converted at the current plan rate. — [Billing](https://elevenlabs.io/docs/overview/administration/billing); [API pricing FAQ](https://elevenlabs.io/pricing/api)
- API FAQ: "Self-serve plans can buy pay-as-you-go credits, which convert at your plan's rate and expire 12 months after purchase." — [API pricing](https://elevenlabs.io/pricing/api)
- Paid-plan rollover: up to two months of unused subscription credits, balance capped at 3× the monthly quota on the pricing FAQ wording ("up to 2x your quota (balance capped at 3x)"). Rollover does not apply to Free. Rollover ends on downgrade or cancel. — [Pricing](https://elevenlabs.io/pricing); [Billing](https://elevenlabs.io/docs/overview/administration/billing)
- "Voice Library voices cannot be used through the API on Free." Custom voices in the library, including instant and professional clones and designed voices, can be referenced by voice ID. — [API pricing](https://elevenlabs.io/pricing/api)

### Inferences

- Build `POST /v1/voices/add` server-side. If `requires_verification` is false and `library_voice_match` is absent, call TTS with `voice_id` on the next request. There is no documented training wait for IVC.
- Turn `remove_background_noise` on only for noisy takes. Clean memorial recordings should leave it off.
- Target 60–120 seconds, one speaker, MP3 at 192 kbps, RMS around −23 to −18 dB. Do not send a long archive. The guide says extra minutes can make the clone less stable.
- Starter is the switch-on plan: IVC, 10 custom slots, commercial licence, 30,000 credits. Creator is the first plan with PVC, which this product should not use for other people.
- One paid workspace, plus PAYG top-ups, is the usage-based path. Do not shard traffic across the six free keys.

### Gaps

- No primary page in this pass stated a maximum file size, a maximum file count, or a maximum total duration for `files` on `POST /v1/voices/add`. The 5-second / 10-second minimums are written as app upload rules, not as API validation text.
- The exact error string `voice_limit_reached` was not on the fetched 400/401 error page. Slot exhaustion is described only as "upgrade" or "delete a voice."
- The subscription field `can_use_instant_voice_cloning` was not in the fetched docs. The owner's live free-key result (`false`, `voice_limit=3`) matches the billing page and the slot table, but the field name is unverified here.
- Minimum PAYG purchase (a secondary October 2026 note said USD 5) was not on the fetched billing page.
- No primary sentence says the IVC `voice_id` is usable in the same second. "Ready in seconds" is marketing copy. The API returns the id on HTTP 200.

## Professional voice cloning (PVC)

### Takeaway

PVC is a separate pipeline, Creator plan and above, own voice only, with a live voice CAPTCHA. It is not a usable path for a memorial product that clones someone else, living or dead.

### Cited Findings

- "Creating a PVC requires you to be on the Creator plan or above." — [Professional Voice Cloning quickstart](https://elevenlabs.io/docs/eleven-api/guides/how-to/voices/professional-voice-cloning)
- "No. You can only create a Professional Voice Clone of your own voice. Even with their consent, you cannot clone someone else's voice. All Professional Voice Clones require a verification process to confirm that the voice belongs to you." Sharing is the other path: the owner creates and verifies on their own account, then shares a link. — [Professional Voice Cloning](https://elevenlabs.io/docs/eleven-creative/voices/voice-cloning/professional-voice-cloning)
- Create metadata first: `POST https://api.elevenlabs.io/v1/voices/pvc`, JSON. Required: `name`, `language` ("Language used in the samples"). Optional: `description`, `labels` (map; keys `language`, `accent`, `gender`, or `age`). 200: `voice_id`. — [Create PVC voice](https://elevenlabs.io/docs/api-reference/voices/pvc/create)
- Add audio: `POST /v1/voices/pvc/{voice_id}/samples`, multipart. Required: `files`. Optional: `remove_background_noise` (same warning as IVC). 200: list of sample objects. — [Add samples to PVC voice](https://elevenlabs.io/docs/api-reference/voices/pvc/samples/create)
- Captcha submit: `POST /v1/voices/pvc/{voice_id}/captcha`, multipart, required field `recording` ("Audio recording of the user"). 200: `status` (`ok` on success). — [Verify PVC verification captcha](https://elevenlabs.io/docs/api-reference/voices/pvc/verification/captcha/verify)
- Official quickstart: `voices.pvc.verification.captcha.get` returns a base64 image of lines the voice owner must read aloud. Then `captcha.verify` with the recording. If that fails, `voices.pvc.verification.request` with `files` asks for manual verification and "will take longer." Manual verification is for cases such as a visually impaired owner. Support decides which files are required. — [Professional Voice Cloning quickstart](https://elevenlabs.io/docs/eleven-api/guides/how-to/voices/professional-voice-cloning)
- Audio: spoken only, no singing. Bare minimum "30 minutes," "at least an hour" in one step of the UI, "closer to 2-3 hours" for the best result. Help center recommended length: 30–180 minutes. More than one speaker, music, noise, or reverb is copied into the clone. Eleven v4 "captures the source recording more faithfully than earlier models, including background noise." Split multi-hour uploads into about 30-minute files. Samples must be in a supported language. — [Professional Voice Cloning](https://elevenlabs.io/docs/eleven-creative/voices/voice-cloning/professional-voice-cloning); [What files do you accept](https://elevenlabs.io/docs/help-center/product/voices/voice-cloning/what-files-do-you-accept-for-voice-cloning)
- Verify with the same equipment and a similar tone. Failure: wait 24 hours, or contact support. — [Professional Voice Cloning](https://elevenlabs.io/docs/eleven-creative/voices/voice-cloning/professional-voice-cloning)
- Training time, same official page, three wordings: "usually fine-tuning will take 3-6 hours"; a queue step "can take between 6-24 hours"; "usually take between 3-6, but it can take up to 24 hours." Email when ready. An unverified PVC can be deleted from My Voices 24 hours after the last verification attempt; sooner only via support@elevenlabs.io. — [Professional Voice Cloning](https://elevenlabs.io/docs/eleven-creative/voices/voice-cloning/professional-voice-cloning)
- PVC slots, separate from custom voice slots: Free and Starter: 0. Creator, Pro, and legacy Scale: 1. Scale and legacy Business: 3. Business: 10. Enterprise: custom. Extra slots can be earned if a shared PVC is marked Studio Quality in the Voice Library. "The total number of custom voices you can have (including PVCs) depends on your subscription tier." Downgrade below Creator: the PVC stays, but cannot be used until the plan is Creator or above. — [Professional Voice Cloning](https://elevenlabs.io/docs/eleven-creative/voices/voice-cloning/professional-voice-cloning)
- Concepts page: PVC fine-tunes a model on the samples, unlike IVC. "PVC creation takes minutes rather than seconds" on that page, which conflicts with the 3–6 hour FAQ. Plan gate restated: Creator or above. — [Voice cloning: how it works](https://elevenlabs.io/docs/eleven-api/concepts/voice-cloning)
- Marketing: "Professional clones are ready in two to four hours." That is a third timeline. — [Clone your voice](https://join.elevenlabs.io/voice-cloning)

### Inferences

- Do not build PVC for Posthumous memorials. The speaker must be the ElevenLabs account holder and must pass a live captcha. A deceased person cannot. A family member's written consent does not unlock PVC of that person's voice.
- The only PVC-shaped design that the rules allow: the living subject creates and verifies the clone on their own ElevenLabs account and shares it. That fights the product model (one app workspace, many subjects).
- IVC is the feature to implement. PVC is optional later only for a living user cloning themselves, and only after Creator.
- Prefer the product FAQ (3–6 hours, up to 24) over the concepts page ("minutes") and the marketing page ("two to four hours").

### Gaps

- This pass did not fetch `POST /v1/voices/pvc/{voice_id}/train`. A 27 November 2026 secondary article says the OpenAPI spec includes that route, plus `GET /v1/voices/pvc/{voice_id}/captcha` and `POST /v1/voices/pvc/{voice_id}/verification`. The official quickstart shows captcha get/verify and manual verification, and stops before a train call in the fetched text. — [secondary write-up](https://aidealspro.com/elevenlabs-voice-cloning-api/)
- No credit price for PVC training was published on the fetched pages. Generation is billed as normal TTS.
- No max upload size for PVC samples was stated.

## Voice verification, consent, deceased people, and no-go voices

### Takeaway

IVC consent is a UI attestation, not an API field. PVC consent is a voice CAPTCHA and is limited to the account holder's own voice. Cloning a deceased person is not banned outright. It is banned when it is reasonably likely to cause harm or when it infringes post-mortem rights. Prominent public figures can be blocked as no-go voices.

### Cited Findings

- Prohibited Use Policy, last updated 9 October 2026, section 3: "Cloning, synthesizing, or impersonating the voice, identity, or likeness of any living individual without their explicit and informed consent or other valid authorization, or of any deceased individual in a manner that is reasonably likely to cause harm or infringes applicable post-mortem rights." — [Prohibited Use Policy](https://elevenlabs.io/use-policy)
- Same policy, section 11: "You also may not use our Services or Output to synthetically recreate or simulate another real person, living or deceased, giving evidence or testimony, including a witness or victim statement, in any court, tribunal, arbitration, disciplinary, regulatory, or other official proceeding." — [Prohibited Use Policy](https://elevenlabs.io/use-policy)
- Section 7: do not use biometric or voice data "to identify or profile an individual." Do not submit medical records, payment numbers, or government ID numbers without prior written agreement. — [Prohibited Use Policy](https://elevenlabs.io/use-policy)
- Section 8: do not circumvent "any voice verification systems such as Voice CAPTCHA." — [Prohibited Use Policy](https://elevenlabs.io/use-policy)
- Section 10: disclose AI interaction where the law requires it, or where silence would materially mislead. Do not strip ElevenLabs watermarks or provenance to hide that audio is AI. — [Prohibited Use Policy](https://elevenlabs.io/use-policy)
- "If you believe your voice has been used without your consent, you can submit an Unauthorized Use of Voice report here." The policy page also has a general violation report link. The fetched markdown did not include the destination URLs. — [Prohibited Use Policy](https://elevenlabs.io/use-policy)
- IVC UI consent line, quoted above. API create body has no consent field. — [Instant Voice Cloning](https://elevenlabs.io/docs/eleven-creative/voices/voice-cloning/instant-voice-cloning); [Create IVC voice](https://elevenlabs.io/docs/api-reference/voices/ivc/create)
- Concepts page: both IVC and PVC include verification. "The verification process uses voice-captcha technology to confirm that you are the person providing the voice samples." It also says verification cannot prove the recording belongs to the requester, only that the requester was present. Responsibility stays with the creator. This sits in tension with the IVC API, which can return `requires_verification: false` with no captcha field. — [Voice cloning: how it works](https://elevenlabs.io/docs/eleven-api/concepts/voice-cloning)
- No-go voices: a safeguard "to detect and prevent the creation of specific voice clones" that "approximate the voices of prominent public figures." Banned voices "are blocked and are no longer usable." The help page says they are "working to expand this safeguard to other languages." Enforcement can include warnings, voice removal, account ban, and cooperation with authorities. — [What are No-Go Voices?](https://elevenlabs.io/docs/help-center/legal/what-are-no-go-voices)
- `library_voice_match` is the API signal that samples hit a protected library voice. — [Create IVC voice](https://elevenlabs.io/docs/api-reference/voices/ivc/create)
- Account holder must be at least 18. Apps directed at under-18s are prohibited unless ElevenLabs approves them in writing. — [Prohibited Use Policy](https://elevenlabs.io/use-policy)

### Inferences

- For a living subject, the product UI must collect an explicit attestation before `POST /v1/voices/add`. The API will not store that attestation. Posthumous should store it itself.
- For a deceased subject, IVC is the only technical path, and it is lawful on ElevenLabs' terms only if the use is not reasonably likely to cause harm and does not infringe post-mortem rights. The policy does not ask for a death certificate or an estate form. The product still needs its own authorization record.
- PVC captcha cannot be completed by an estate. Do not plan a "family verifies the deceased voice" PVC flow.
- Expect some famous voices to fail at create time via no-go detection or `library_voice_match`. The blocked-person list is not published.
- The concepts page's "both IVC and PVC include a voice captcha" should not be implemented as "IVC always needs a captcha." The API returns a boolean. Handle `requires_verification: true` when it happens; do not invent a captcha step for every IVC.

### Gaps

- No primary page in this pass gave a deceased-person checklist (estate consent, next of kin, or a required UI string).
- The Unauthorized Use report URL was not in the fetched policy markdown.
- No list of no-go voices, and no error code for a no-go rejection, was documented.
- It is unclear when IVC sets `requires_verification` to true besides `library_voice_match`.

## Text to speech: endpoints, models, cost, Vietnamese, settings, tags

### Takeaway

Batch TTS is `POST /v1/text-to-speech/{voice_id}`. Vietnamese is on `eleven_v4`, `eleven_v4_turbo`, `eleven_v3`, `eleven_v3_conversational`, `eleven_flash_v2_5`, and `eleven_turbo_v2_5`. It is not on `eleven_multilingual_v2`. The classic input WebSocket does not accept `eleven_v3` or `eleven_v4`. For a full-turn memorial reply, HTTP TTS on `eleven_v4_turbo` is the documented low-latency choice that still supports Vietnamese phoneme dictionaries and audio tags.

### Cited Findings

- Create speech: `POST /v1/text-to-speech/{voice_id}`. Query: `enable_logging` (default true), `optimize_streaming_latency` (deprecated, 0–4), `output_format` (default `mp3_44100_128`). Header: `xi-api-key`. — [Create speech](https://elevenlabs.io/docs/api-reference/text-to-speech/convert)
- Body fields confirmed on that page: `text` (required), `model_id` (default `eleven_multilingual_v2`), `language_code` (ISO 639-1; ignored if the model does not support it; "not supported for multilingual_v2 models"), `voice_settings`, `pronunciation_dictionary_locators` (up to 3, applied in order), `previous_request_ids` (max 3), `next_request_ids` (max 3), `use_pvc_as_ivc`, `apply_text_normalization` (`auto` | `on` | `off`, default `auto`), `apply_language_text_normalization` (deprecated, Japanese only). — [Create speech](https://elevenlabs.io/docs/api-reference/text-to-speech/convert)
- The same page describes, with the labels stripped by the renderer but the names used in the prose: a seed integer "between 0 and 4294967295" ("Determinism is not guaranteed"); "the text that came before" (`previous_text`); "the text that comes after" (`next_text`). If both `previous_text` and `previous_request_ids` are sent, `previous_text` is ignored. Same rule for `next_text` and `next_request_ids`. Request stitching needs the same model. — [Create speech](https://elevenlabs.io/docs/api-reference/text-to-speech/convert)
- `enable_logging=false` turns on Zero Retention Mode for that request. "History features are unavailable for this request, including request stitching." ZRM is Enterprise-only. — [Create speech](https://elevenlabs.io/docs/api-reference/text-to-speech/convert)
- `output_format` is `codec_sample_rate_bitrate`. Example in the docs: `mp3_22050_32`. "MP3 with 192kbps bitrate requires you to be subscribed to Creator tier or above. PCM and WAV formats with 44.1kHz sample rate requires you to be subscribed to Pro tier or above." μ-law is called out for Twilio. Reverb and non-zero pan are rejected (400) for `ulaw_*`, `alaw_*`, and `pcm_*`. — [Create speech](https://elevenlabs.io/docs/api-reference/text-to-speech/convert)
- Input-streaming WebSocket: `GET wss://api.elevenlabs.io/v1/text-to-speech/{voice_id}/stream-input`. Suited to text that arrives in chunks, and to word-audio alignment. "It may not be the best choice when the entire input text is available upfront." — [WebSocket](https://elevenlabs.io/docs/api-reference/text-to-speech/v-1-text-to-speech-voice-id-stream-input)
- That WebSocket "does not support the `eleven_v3` or `eleven_v4` models." v3/v4 dialogue over a socket is "Realtime Text to Dialogue" / Text to Dialogue WebSocket, a different API. — [Generate audio in real-time](https://elevenlabs.io/docs/eleven-api/guides/how-to/websockets/realtime-tts)
- WebSocket `voice_settings`: `stability` default 0.5, `similarity_boost` default 0.75, `style` default 0 ("available on V2+ models"), `use_speaker_boost` default true ("available on V2+ models"), `speed` default 1, "Values range from 0.7 to 1.2." Send settings on the first message; they can be overridden per message. `chunk_length_schedule` example `[120, 160, 250, 290]` controls how many characters are buffered before audio is generated. — [WebSocket](https://elevenlabs.io/docs/api-reference/text-to-speech/v-1-text-to-speech-voice-id-stream-input); [Generate audio in real-time](https://elevenlabs.io/docs/eleven-api/guides/how-to/websockets/realtime-tts)
- Official skills reference, which disagrees on the speed range: `stability` 0.0–1.0 default 0.5; `similarity_boost` 0.0–1.0 default 0.75; `style` 0.0–1.0 default 0.0 ("v2 and v3 models; not supported on Eleven v4"); `speed` "0.25–4.0 for the REST API; the Agents Platform restricts to 0.7–1.2. Not supported on Eleven v4"; `use_speaker_boost` boolean default true; `clone_strength` 0.0–1.0 for a PVC fine-tuned for v4, "0 is recommended." "Eleven v4 (`eleven_v4`, `eleven_v4_turbo`) uses only `stability` and `similarity_boost`, plus `clone_strength`." "SSML is not supported on v4." — [voice-settings.md](https://github.com/elevenlabs/skills/blob/main/text-to-speech/references/voice-settings.md)
- v4 product page: Stability and Similarity only. Style and Speed "are not available in Eleven v4, and SSML is not supported." Audio tags such as `[whispering]`, `[shouting]`, `[laughing]` direct delivery; "They're not perfect yet." Clone Strength appears when a PVC is used with v4; "For most voices, start at 0%." — [Eleven v4](https://elevenlabs.io/docs/overview/capabilities/text-to-speech/eleven-v4)
- Model IDs and languages on the models page: `eleven_v4` and `eleven_v4_turbo` are 90+ languages and the published list includes "Vietnamese (vi)". `eleven_v3` and `eleven_v3_conversational` are 70+ languages and the published lists include "Vietnamese (vi)". `eleven_flash_v2_5` is every `eleven_multilingual_v2` language plus `hu`, `no`, `vi`. `eleven_turbo_v2_5` lists `vi` and is marked "functionally equivalent" to Flash v2.5 except Flash is lower latency; "We recommend using the Flash models over Turbo models in all use cases." `eleven_multilingual_v2` language list does not include `vi`. — [Models](https://elevenlabs.io/docs/overview/models)
- `language_code` is ISO 639-1 for Vietnamese: `vi`. Codes without an ISO 639-1 code use ISO 639-3 (examples given: `ast`, `yue`, `ceb`, `fil`, `kam`, `ckb`). That exception list does not include Vietnamese. — [Models](https://elevenlabs.io/docs/overview/models)
- Latency on the models page, "median, excluding application & network latency": `eleven_v4_turbo` ~100 ms; `eleven_v3_conversational` ~165 ms; `eleven_flash_v2_5` ~100 ms; `eleven_flash_v2` ~135 ms. No median is published there for `eleven_v4` or `eleven_v3`. — [Models](https://elevenlabs.io/docs/overview/models)
- Conflicting marketing latency: Flash v2.5 "~75 ms"; "Eleven v3 Conversational ~280 ms"; "Eleven v4 Turbo ~100 ms." — [Text to Speech API](https://elevenlabs.io/text-to-speech-api). API pricing cards repeat v4 Turbo "~100 ms", v3 Conversational "~280 ms", Flash/Turbo "~75 ms." — [API pricing](https://elevenlabs.io/pricing/api)
- Character caps, API pricing FAQ: "The maximum request size is 10,000 characters for Eleven v4 and Multilingual v2, 5,000 for Eleven v3, and 40,000 for Flash and Turbo v2.5." — [API pricing](https://elevenlabs.io/pricing/api)
- Conflicting models-page feature line: Eleven v4 "100,000 character limit." Eleven v3 "5,000 character limit." Flash "40,000 character limit." — [Models](https://elevenlabs.io/docs/overview/models)
- Web app caps, pricing FAQ: "a single generation can run to 10,000 characters on Eleven v4 and 5,000 on other models." — [Pricing](https://elevenlabs.io/pricing)
- Older help page, which does not mention v3 or v4, so treat it as possibly stale: Flash v2.5 and Turbo v2.5 "up to 40,000 characters"; Multilingual v1 and v2 "up to 10,000"; error `max_character_limit_exceeded`. Example body: `"detail": { "status": "max_character_limit_exceeded", "message": "..." }`. — [API error 400 or 401](https://elevenlabs.io/docs/help-center/technical/api-error-code-400-or-401)
- Credit multipliers, pricing FAQ: "On the website, every model costs 1 credit per character. Through the API, Eleven v4, v3, and Multilingual v2 also cost 1 credit, while Turbo, Flash, and v3 Conversational models cost 0.5." — [Pricing](https://elevenlabs.io/pricing)
- Dollar prices, same on every plan: "USD 0.08 per 1,000 characters on Eleven v4, v3, and Multilingual v2, and USD 0.04 on Eleven v4 Turbo, v3 Conversational, and Flash and Turbo models." — [API pricing](https://elevenlabs.io/pricing/api)
- Free included usage: "10,000 characters on Eleven v4, v3 and Multilingual v2, 20,000 on Turbo-class models." That matches 10,000 credits at 1.0 and 0.5 credits per character. — [API pricing](https://elevenlabs.io/pricing/api)
- "Dollar prices are the same on every plan. Self-serve plans deduct credits at a plan-specific rate." — [API pricing](https://elevenlabs.io/pricing/api)
- HTTP TTS holds a concurrency slot for the whole request. On the TTS WebSocket, "only the time where our model is generating audio counts." An idle socket mostly does not count. Text to Dialogue WebSockets are different: one open connection holds one dialogue session the whole time, from a separate pool, and "audio generated over the connection does not count towards your standard concurrency limit." — [Models](https://elevenlabs.io/docs/overview/models)
- Dialogue WebSocket session caps: Free 14, Starter 21, Creator 35, Pro 70, Scale 105, Business 105, Enterprise elevated. Over the cap: `too_many_concurrent_requests`. A dialogue socket closes after 20 seconds of inactivity unless `keep_alive` is sent. — [Models](https://elevenlabs.io/docs/overview/models)
- v4 "is available via the Text to Dialogue API." v4 Turbo "is available via the Text to Dialogue websocket." v3 is usable on both Text to Dialogue and Text to Speech. — [Models](https://elevenlabs.io/docs/overview/models)

### Inferences

- For a turn-based talk (router returns a full answer, then the clone speaks), call `POST /v1/text-to-speech/{voice_id}` with `model_id=eleven_v4_turbo` and `language_code=vi` or `en`. Cost is 0.5 credit per character, USD 0.04 per 1,000 characters. Do not use `eleven_multilingual_v2` for Vietnamese: `vi` is not in its language list, and `language_code` is ignored on that model.
- Use `eleven_v4` when quality matters more than the first byte, at 1 credit per character. Use `eleven_flash_v2_5` when the reply is short and latency matters, knowing phoneme-dictionary rules are documented for v4 / v4 Turbo / v3 / English Flash v2, not for Flash v2.5.
- Do not put `eleven_v4` or `eleven_v4_turbo` on `/stream-input`. If audio must start while the router is still producing tokens, use the Text to Dialogue WebSocket and budget a dialogue session, not a normal TTS slot.
- On v4 and v4 Turbo, do not send `style` or `speed`. Control pace with punctuation and audio tags. Treat tag spellings as soft: the v4 page uses `[whispering]`, `[shouting]`, `[laughing]`; the skills file uses `[whispers]`, `[excited]`, `[sighs]`.
- `seed` is best-effort. Do not promise identical audio.
- Pass `previous_text` / `next_text` only when stitching inside one answer. They are ignored if the matching request-id list is also sent. They do not work with `enable_logging=false`.

### Gaps

- The HTTP chunked route `POST /v1/text-to-speech/{voice_id}/stream` was not fetched in this pass. The convert route and the input WebSocket were. Confirm the stream path in the API reference before coding it.
- The Text to Dialogue WebSocket path and its body were not fetched. The models page says v4 Turbo is available there, and the realtime guide says the classic socket rejects v3 and v4.
- Full `output_format` enum was not on the fetched convert page, only the pattern, the default `mp3_44100_128`, the 192 kbps Creator gate, and the 44.1 kHz PCM/WAV Pro gate.
- Which concurrency column applies to v3 and v4 is not stated. The table columns are "Multilingual v2" and "Flash," not v3/v4.
- No published median latency for non-turbo `eleven_v4` or `eleven_v3`.
- The 10,000 vs 100,000 character conflict for v4 is unresolved. Code should handle `max_character_limit_exceeded` and start from the pricing FAQ cap of 10,000 for v4 and 5,000 for v3.
- REST `speed` 0.25–4.0 (skills file) vs WebSocket 0.7–1.2 (API schema) was not reconciled on one official page. v4 ignores speed either way.
- An exhaustive audio-tag list, and whether `<break>` SSML works on Flash or Turbo, was not fetched. v4 and v4 Turbo: SSML is explicitly unsupported.

## Pronunciation dictionaries

### Takeaway

Attach up to three dictionaries per TTS request with `pronunciation_dictionary_locators`. Alias rules work as text substitution on every model. Phoneme rules (IPA or CMU) are documented for `eleven_v4`, `eleven_v4_turbo`, `eleven_v3`, and `eleven_flash_v2` only. For Vietnamese names, use alias rules, or phonemes on v4 / v4 Turbo / v3.

### Cited Findings

- TTS field: `pronunciation_dictionary_locators`, "a list of pronunciation dictionary locators (id, version_id)," "applied in order," "up to 3 locators per request." — [Create speech](https://elevenlabs.io/docs/api-reference/text-to-speech/convert)
- SDK locator fields: `pronunciation_dictionary_id`, `version_id`. The guide creates a dictionary from a `.pls` file via `pronunciation_dictionaries.create_from_file(file, name=...)`. — [Using pronunciation dictionaries](https://elevenlabs.io/docs/eleven-api/guides/how-to/text-to-speech/pronunciation-dictionaries)
- Replace every rule: `POST /v1/pronunciation-dictionaries/{pronunciation_dictionary_id}/set-rules`. Body: `rules` array. 200: `id`, `version_id`, `version_rules_num`. — [Set pronunciation dictionary rules](https://elevenlabs.io/docs/api-reference/pronunciation-dictionaries/rules/set)
- Alias rule: `string_to_replace`, `type: "alias"`, `alias`, `case_sensitive` default true, `word_boundaries` default true. — [Set pronunciation dictionary rules](https://elevenlabs.io/docs/api-reference/pronunciation-dictionaries/rules/set)
- Phoneme rule: `string_to_replace`, `type: "phoneme"`, `phoneme`, `alphabet`, same case and boundary flags. The reference example uses `alphabet: "ipa"`. — [Set pronunciation dictionary rules](https://elevenlabs.io/docs/api-reference/pronunciation-dictionaries/rules/set)
- PLS is the file format. Docs show both `<phoneme>` and `<alias>` lexemes, `alphabet="ipa"`, and `xml:lang`. "ElevenLabs supports both IPA and CMU alphabets." CMU example: tomato as "T AH M EY T OW". IPA example: `/ˈɛndʒɪnˈɛks/`. PLS graphemes are case sensitive, so the guide adds both `tomato` and `Tomato`. — [Using pronunciation dictionaries](https://elevenlabs.io/docs/eleven-api/guides/how-to/text-to-speech/pronunciation-dictionaries); [Agents pronunciation dictionaries](https://elevenlabs.io/docs/eleven-agents/customization/voice/pronunciation-dictionary)
- "Pronunciation dictionary phoneme tags only work with eleven_v4, eleven_v4_turbo, eleven_flash_v2 and eleven_v3 models. Other models skip dictionary phoneme tags and use the default pronunciation. For other models, use alias tags instead." "If you want to use IPA and CMU pronunciations in languages other than English, you will have to switch to the eleven_v4 or eleven_v4_turbo model." The agents page adds `eleven_v3` to that non-English sentence. — [Using pronunciation dictionaries](https://elevenlabs.io/docs/eleven-api/guides/how-to/text-to-speech/pronunciation-dictionaries); [Agents pronunciation dictionaries](https://elevenlabs.io/docs/eleven-agents/customization/voice/pronunciation-dictionary)
- `eleven_flash_v2` is English-only. `eleven_flash_v2_5` and `eleven_turbo_v2_5` are the Vietnamese-capable fast models, and they are not in the phoneme-model list. — [Models](https://elevenlabs.io/docs/overview/models)
- Blog table (ElevenLabs blog, not the API reference): alias rules yes on v4, v4 Turbo, v3, Flash v2, Turbo v2, and Multilingual v2. Phoneme rules yes on v4, v4 Turbo, v3, and Flash v2; no on Turbo v2 and Multilingual v2. Inline IPA yes on v4, v4 Turbo, and v3 only. SSML `<phoneme>` yes on Flash v2 and Turbo v2, English only; no on v4, v4 Turbo, v3, and Multilingual v2. — [Pronunciation dictionary guide](https://elevenlabs.io/blog/pronunciation-dictionary-guide)
- Agents can store the same locators at `conversation_config.tts.pronunciation_dictionary_locators`. — [Agents pronunciation dictionaries](https://elevenlabs.io/docs/eleven-agents/customization/voice/pronunciation-dictionary)

### Inferences

- Vietnamese kinship terms and personal names should be alias rules (`string_to_replace` → a spelling the model already says well) if the runtime model is Flash v2.5. Move to phoneme rules only on `eleven_v4` or `eleven_v4_turbo`.
- `set-rules` replaces the whole rule list and returns a new `version_id`. TTS calls must send that new version. An old `version_id` will keep the old pronunciations.
- CMU is an English phone set. Do not use it for Vietnamese. Use IPA on v4, or alias spellings.

### Gaps

- The create-from-rules and create-from-file REST paths were not fetched. Only `set-rules` and the SDK `create_from_file` method were.
- No max rule count, max PLS size, or per-account dictionary cap was found.
- The guide and the agents page disagree on whether non-English IPA requires v4 only, or v3 as well. The agents page is the broader list (`eleven_v3`, `eleven_v4`, `eleven_v4_turbo`).

## Speech to text: Scribe batch and realtime

### Takeaway

Batch is `POST /v1/speech-to-text` with `model_id`. `scribe_v2` is still a documented model; `scribe_v3` is the successor. Realtime is `wss://api.elevenlabs.io/v1/speech-to-text/realtime` with `scribe_v2_realtime` (default) or `scribe_v3_live`. Browser clients must use a single-use token, not the API key. Free includes 4.5 hours of batch and 2.5 hours of realtime. Published accuracy is not broken out for Vietnamese.

### Cited Findings

- `POST https://api.elevenlabs.io/v1/speech-to-text`, multipart. `model_id` is required. Query: `enable_logging` (default true; false is Enterprise ZRM), `token` (a `batch_scribe` single-use token, 15 minutes, one use). — [Create transcript](https://elevenlabs.io/docs/api-reference/speech-to-text/convert)
- `file`: "100ms minimum audio length." "All major audio and video formats are supported." "The file size must be less than 5.0GB." Exactly one of `file` or `cloud_storage_url` must be provided (the page still says this while also documenting `source_url`). — [Create transcript](https://elevenlabs.io/docs/api-reference/speech-to-text/convert)
- `cloud_storage_url` is deprecated: "will be removed in the future. Use `source_url` instead." HTTPS, under 2GB, including pre-signed S3, GCS, and R2 URLs. `source_url` also accepts "hosted video or audio files, YouTube video URLs, TikTok video URLs, and other video hosting services." — [Create transcript](https://elevenlabs.io/docs/api-reference/speech-to-text/convert)
- `language_code`: ISO 639-1 or ISO 639-3. Null means auto-detect. `secondary_language_codes` is "Supported by scribe_v3." — [Create transcript](https://elevenlabs.io/docs/api-reference/speech-to-text/convert)
- `diarize` (boolean). `num_speakers`: "The maximum amount of speakers that can be predicted is 32." Null lets the model use its own maximum. `diarization_threshold` only when `diarize=true` and `num_speakers` is null; default "0.22 usually." — [Create transcript](https://elevenlabs.io/docs/api-reference/speech-to-text/convert)
- `timestamps_granularity`: `'word'` or `'character'`. The multichannel section also says the value must not be `'none'` for combined output, so `none` exists. — [Create transcript](https://elevenlabs.io/docs/api-reference/speech-to-text/convert)
- `tag_audio_events`: tags such as `(laughter)` and `(footsteps)`. Word `type` is `word`, `spacing`, or `audio_event`. — [Create transcript](https://elevenlabs.io/docs/api-reference/speech-to-text/convert)
- `keyterms`: max 1,000 terms, each at most 50 characters and at most 5 words. Forbidden characters: `< > { } [ ] \`. "Additional 20% surcharge on the base transcription cost." More than 100 terms: minimum billable duration 20 seconds. — [Create transcript](https://elevenlabs.io/docs/api-reference/speech-to-text/convert)
- `webhook` true returns early (the page lists HTTP 202 as well as 200). `webhook_id` optional. `webhook_metadata`: JSON string, max depth 2, max 16KB. Webhook body includes `message`, `request_id`, `transcription_id`. — [Create transcript](https://elevenlabs.io/docs/api-reference/speech-to-text/convert)
- Other batch fields: `file_format` `pcm_s16le_16` or `other` (PCM must be 16-bit, 16 kHz, mono, little-endian, and is lower latency); `temperature` 0.0–2.0; `seed` 0–2147483647, determinism not guaranteed; `no_verbatim` (scribe_v2, scribe_v2_medical, scribe_v3); `entity_detection` / `entity_redaction` categories `pii`, `phi`, `pci`, `other`, `offensive_language`; `detect_speaker_roles` needs `diarize=true`, adds 10%, and renames speakers to `agent` and `customer`; `use_multi_channel` max 5 channels, each billed at full duration; `transcript_edit` max 2,000 characters, extra 30%, minimum 10 seconds billed. — [Create transcript](https://elevenlabs.io/docs/api-reference/speech-to-text/convert)
- Sync response: `language_code` (example `'eng'`, not `en`), `language_probability` (0–1), `text`, `words[]` with `text`, `type`, `logprob`, `start`, `end`, `speaker_id`, optional `characters`, `audio_duration_secs`, `transcription_id`. — [Create transcript](https://elevenlabs.io/docs/api-reference/speech-to-text/convert)
- Model table: `scribe_v2` "previous state-of-the-art… succeeded by `scribe_v3`," 90+ languages. `scribe_v3` "27% fewer errors" is on the pricing card ("27% fewer errors than Scribe v2"), not a language split. `scribe_v2_realtime` and `scribe_v3_live` ("43% fewer errors than v2 Realtime" on the pricing card) are the realtime IDs. — [Models](https://elevenlabs.io/docs/overview/models); [API pricing](https://elevenlabs.io/pricing/api)
- Pricing card for Scribe v2: "Over 98% transcription accuracy." No Vietnamese or English WER is published next to that sentence. — [API pricing](https://elevenlabs.io/pricing/api)
- Prices, API FAQ, fetched 1 December 2026: batch Scribe v3, v2, and v2 Medical USD 0.20 per hour. Realtime Scribe v3 Live or v2 Realtime USD 0.22 per hour. "Billing is per second with no minimum." Keyterm prompting USD 0.050 per hour on batch and on realtime. Keyterm library USD 0.050 on Scribe v3 Live. Transcript editing USD 0.066 per hour on batch and realtime. — [API pricing](https://elevenlabs.io/pricing/api)
- Those add-on dollars do not match the API reference percentages exactly. 20% of USD 0.20 is USD 0.04, not USD 0.050. 30% of USD 0.20 is USD 0.06, not USD 0.066. Both pages are current ElevenLabs pages. — [Create transcript](https://elevenlabs.io/docs/api-reference/speech-to-text/convert); [API pricing](https://elevenlabs.io/pricing/api)
- Creative-product FAQ, different unit: "Speech to Text uses 330 per minute." That is 19,800 credits per hour. It does not convert to USD 0.20/hour at the TTS credit price (1 credit ≈ USD 0.00008). Billing docs say credit cost depends on plan, surface, product, and model. — [Pricing](https://elevenlabs.io/pricing); [Billing](https://elevenlabs.io/docs/overview/administration/billing)
- Free STT: "4.5 hours of Scribe batch, and 2.5 hours of realtime." — [API pricing](https://elevenlabs.io/pricing/api)
- Realtime: `wss://api.elevenlabs.io/v1/speech-to-text/realtime`. "Audio chunks are sent as `input_audio_chunk` messages." Results: `partial_transcript` (interim, may change) and `committed_transcript` (stable for that segment). Auth: `xi-api-key` header, or `token` query from the single-use token endpoint. — [Realtime](https://elevenlabs.io/docs/api-reference/speech-to-text/v-1-speech-to-text-realtime)
- `model_id` enum: `scribe_v2_realtime` (default), `scribe_v3_live`. `commit_strategy`: `manual` (default), `vad`, `turn_prediction`. "`turn_prediction` additionally commits as soon as the model predicts the speaker has finished their turn (only for models that predict turns)." The models page says `scribe_v3_live` has turn prediction. — [Realtime](https://elevenlabs.io/docs/api-reference/speech-to-text/v-1-speech-to-text-realtime); [Models](https://elevenlabs.io/docs/overview/models)
- Realtime `audio_format`: `pcm_8000`, `pcm_16000` (default), `pcm_22050`, `pcm_24000`, `pcm_44100`, `pcm_48000`, `ulaw_8000`. Session config also has `language_code`, `vad_silence_threshold_secs`, `vad_threshold`, `min_speech_duration_ms`, `min_silence_duration_ms`, `include_timestamps`, `include_language_detection`, `keyterms`, `no_verbatim`, `enable_logging`. — [Realtime](https://elevenlabs.io/docs/api-reference/speech-to-text/v-1-speech-to-text-realtime)
- Pricing latency: Scribe v2 Realtime "Low latency (~150 ms)." — [API pricing](https://elevenlabs.io/pricing/api)
- An ElevenLabs integration article says realtime keyterms can be repeated query params, and that the client should use a single-use token. It says "up to 50 keyterms." The batch reference allows 1,000. Those limits may differ by API. — [Speech to Text API integration](https://elevenlabs.io/insights/speech-to-text-api-integration)
- Concurrency, models page: STT and realtime STT are separate and higher than TTS. Free 8 batch / 6 realtime; Starter 12 / 9; Creator 20 / 15; Pro 40 / 30; Scale 60 / 45; Business 60 / 45; Enterprise elevated. — [Models](https://elevenlabs.io/docs/overview/models)

### Inferences

- Upload and recorded samples: `scribe_v2` is a valid `model_id` today. `scribe_v3` is the documented successor (fewer errors, number formatting, language hints). New code should call `scribe_v3` unless a measured Vietnamese regression says otherwise. The owner's 1 December 2026 check that `scribe_v2` returns Vietnamese, word timestamps, and diarization is consistent with this reference.
- Live talk: mint a `realtime_scribe` token on the server, open the socket from the browser, `language_code=vi` or `en` when known, `commit_strategy=vad` for hands-free turns. Use `turn_prediction` only with `scribe_v3_live`.
- Set `timestamps_granularity=word` and `diarize=true` when the sample may contain an interviewer. Cap `num_speakers` if the recording is a single subject plus one interviewer.
- Prefer `source_url` with a short-lived pre-signed object-storage URL for large files. Do not send the ElevenLabs key to the browser, and do not rely on `cloud_storage_url` for new code.
- Budget STT in dollars (USD 0.20 or 0.22 per hour), not as 330 credits per minute, until a paid account shows the credit debit. The two units do not match.

### Gaps

- No Vietnamese or English word-error rate was published. "Over 98%" is a global Scribe v2 marketing line.
- No maximum audio duration was stated, only 100 ms minimum, 5 GB upload, and 2 GB on the deprecated URL field.
- Realtime keyterm caps (count and characters) were not in the fetched schema. The integration article's "50" may be stale relative to the batch cap of 1,000.
- Numeric defaults for `vad_threshold` and `vad_silence_threshold_secs` were not in the schema extract.
- Whether `scribe_v2` accepts `language_code=vi` specifically, as opposed to auto-detect, was not a documented language list. The owner observed auto-detected Vietnamese. Scribe's "90+ languages" list was not enumerated on the fetched models page.

## Single-use tokens for browser clients

### Takeaway

Mint tokens on the server. The browser may open realtime STT, batch STT, or the TTS WebSocket with that token. HTTP TTS, IVC, and PVC stay on the server with `xi-api-key`. Tokens last 15 minutes and are single-use.

### Cited Findings

- `POST /v1/single-use-token/{token_type}`. `token_type` enum: `realtime_scribe`, `batch_scribe`, `tts_websocket`. Response: `token`, "expires after 15 minutes. Will be consumed on use." Example value shape in the docs: `sutkn_1234567890`. — [Create Single Use Token](https://elevenlabs.io/docs/api-reference/tokens/create)
- Query `max_session_duration_seconds`: "Closes the realtime transcription session opened with this token after this many seconds. Only for `realtime_scribe` tokens." — [Create Single Use Token](https://elevenlabs.io/docs/api-reference/tokens/create)
- Batch STT accepts the token as query `token`, "Alternative to API key or bearer token authentication for frontend clients." — [Create transcript](https://elevenlabs.io/docs/api-reference/speech-to-text/convert)
- Realtime STT: API key in `xi-api-key`, or `token` query. "Use tokens if you want to transcribe audio from the client side." — [Realtime](https://elevenlabs.io/docs/api-reference/speech-to-text/v-1-speech-to-text-realtime)
- The integration article says the token is generated server-side "so your API key is never exposed to the browser." — [Speech to Text API integration](https://elevenlabs.io/insights/speech-to-text-api-integration)

### Inferences

- Vercel functions mint the token. The browser never sees `xi-api-key`. A memorial conversation needs a new `realtime_scribe` token per socket, and a new `tts_websocket` token if the client streams TTS.
- `tts_websocket` is the classic input socket, which rejects `eleven_v3` and `eleven_v4`. A browser that must stream v4 audio needs a server-side HTTP call, or a Dialogue WebSocket path that this pass did not confirm is token-authenticated.
- There is no documented single-use token for `POST /v1/voices/add` or for HTTP `POST /v1/text-to-speech/{voice_id}`.

### Gaps

- No signed-URL scheme for uploading clone samples from the browser to ElevenLabs was found. Upload the sample to Posthumous object storage, then have the server call `/v1/voices/add`.
- Token scope beyond the three `token_type` values was not documented. A `tts_websocket` token should be treated as unusable for STT until proven otherwise.

## Rate limits, concurrency, and error signals

### Takeaway

The limit that matters is concurrent in-flight requests, by plan and by model family, not a published requests-per-minute cap. Over the cap, requests queue (about 50 ms) and then fail with HTTP 429. Read `current-concurrent-requests`, `maximum-concurrent-requests`, `character-cost`, and `request-id` on responses. `quota_exceeded` means the credit balance cannot cover the call.

### Cited Findings

- Concurrency table (models page):

  | Plan | Multilingual v2 | Flash | STT | Realtime STT | Music | SFX | Priority |
  | --- | --- | --- | --- | --- | --- | --- | --- |
  | Free | 2 | 4 | 8 | 6 | 0 | 4 | 3 |
  | Starter | 3 | 6 | 12 | 9 | 2 | 4 | 4 |
  | Creator | 5 | 10 | 20 | 15 | 2 | 6 | 5 |
  | Pro | 10 | 20 | 40 | 30 | 2 | 6 | 5 |
  | Scale | 15 | 30 | 60 | 45 | 5 | 8 | 5 |
  | Business | 15 | 30 | 60 | 45 | 5 | 8 | 5 |
  | Enterprise | Elevated | Elevated | Elevated | Elevated | Highest | Elevated | 6 |

  Startup grants get Scale-level limits. "Speech to Text has an elevated concurrency limit." After the cap, requests queue "alongside lower-priority requests. In practice this typically only adds ~50ms of latency." — [Models](https://elevenlabs.io/docs/overview/models)
- Response headers: `current-concurrent-requests` and `maximum-concurrent-requests`. — [Models](https://elevenlabs.io/docs/overview/models)
- June 2026 ElevenLabs blog: the same concurrency numbers, and HTTP 429 only after the priority queue is still over capacity. Higher plans have higher queue priority. The limit is per model family, so Flash and Multilingual v2 are separate budgets. — [AI rate limiting for voice](https://elevenlabs.io/blog/ai-rate-limiting-for-voice)
- Dialogue session caps and `too_many_concurrent_requests`: see the TTS section. — [Models](https://elevenlabs.io/docs/overview/models)
- Official cost headers: `character-cost`, `request-id`, `x-trace-id`, read from the raw TTS response. The introduction's example uses `model_id: 'eleven_v4'`. — [API introduction](https://elevenlabs.io/docs/api-reference/introduction)
- `quota_exceeded`: "You have insufficient quota to complete the request. You can purchase Pay As You Go credits, or on legacy Creator, Pro, Scale and Business plans, you can enable usage based billing." — [API error 400 or 401](https://elevenlabs.io/docs/help-center/technical/api-error-code-400-or-401)
- `voice_not_found`: wrong `voice_id`. `max_character_limit_exceeded`: text longer than the model cap. The documented error shape uses `detail.status` and `detail.message`. — [API error 400 or 401](https://elevenlabs.io/docs/help-center/technical/api-error-code-400-or-401)
- A third-party connector note, not an ElevenLabs page: 429 can be `rate_limit_exceeded` or `concurrent_limit_exceeded`; some live errors put the specific code in `detail.status` and a generic code in `detail.code`. Treat that as a hint, not a spec. — [Zapier connector notes](https://github.com/zapier/connectors/blob/main/apps/elevenlabs/references/elevenlabs-api-gotchas.md)

### Inferences

- On Free, two simultaneous Multilingual-v2-class TTS calls, or four Flash calls, are the whole budget. A serverless burst from Fluid Compute will 429 if several memorials speak at once. Gate interactive TTS behind a small server-side pool.
- On Starter, plan for 3 concurrent non-Flash TTS calls and 6 Flash calls. A conversation that uses HTTP TTS for one short reply releases the slot when the response returns. Do not hold a Dialogue WebSocket open for the whole visit unless that session cap is the one you sized.
- Branch on `detail.status` and `detail.code`. Map `quota_exceeded` to "buy credits / stop." Map 429 to "retry with backoff." Map a voice-slot failure to "delete a voice or upgrade," once the live error string is known.
- Log `request-id` and `character-cost`. Do not log the text, the transcript, or the audio. That also matches Posthumous's own logging rule.

### Gaps

- No requests-per-minute number was published. Concurrency is the documented limiter.
- The v3/v4 concurrency column is missing, as noted above.
- `voice_limit_reached` was not on the fetched error page.
- Whether `character-cost` is present on STT responses was not shown. The introduction example is TTS. STT is billed by duration, so the header may be absent or may mean something else.

## Data handling, training, retention, and deletion

### Takeaway

Training on customer data is on by default for non-Enterprise accounts, with an account toggle to opt out. Zero Retention Mode is Enterprise-only and is per request (`enable_logging=false`). It does not cover the web UI. Deleting a voice is `DELETE /v1/voices/{voice_id}` and cannot be undone. The docs do not say that this call immediately purges the uploaded samples.

### Cited Findings

- "ElevenLabs uses certain data you provide to us to improve the quality of our audio models for everyone. We don't use your data to clone your voice without your consent." Enterprise: "By default, we don't train on any data from our Enterprise customers, other than as may be necessary to provide services." Anyone else: profile menu → Terms and privacy → Data use → turn off "Improve the models for everyone" → "Update your choice." After that, "new data you submit to us won't be used to train our models." A prior Typeform opt-out should already show in that dialog. — [Is my data used to improve ElevenLabs' AI models?](https://elevenlabs.io/docs/help-center/legal/is-my-data-used-to-improve-eleven-labs-ai-models)
- Privacy policy: voice recordings are an input used to create a "voice model." Purpose includes "Research and develop our AI models," on legitimate interests or consent where the law requires it. "The opt-out only applies to and affects use of your personal information for training after you opt-out." "We won't keep data we generate about your voice for longer than 3 years after your last interaction with us, unless the law requires or allows otherwise." — [Privacy policy](https://elevenlabs.io/privacy-policy)
- ZRM: Enterprise only, and it can be refused for high-risk use. Enable with `enable_logging=false` on eligible endpoints. Web UI traffic is never covered. Third-party LLM providers are contractually barred from training on customer content whether or not ZRM is on. TTS (`/v1/text-to-speech/` and the TTS WebSocket), Speech to Text (audio in and text out), and Text to Dialogue are listed as eligible. History will not show the audio. Usage analytics still record that a request happened, without content. — [Zero Retention Mode](https://elevenlabs.io/docs/eleven-api/resources/zero-retention-mode)
- The fetched ZRM extract says music fine-tune samples are not eligible "because training data and the trained model must be stored." The voice-clone row of that table was cut off before it could be read. — [Zero Retention Mode](https://elevenlabs.io/docs/eleven-api/resources/zero-retention-mode)
- Delete: `DELETE https://api.elevenlabs.io/v1/voices/{voice_id}`. 200: `{ "status": "ok" }`. Failure can be HTTP 500 with an error message. — [Delete voice](https://elevenlabs.io/docs/api-reference/voices/delete)
- Help center: "Deleting a voice cannot be undone, and you will be asked to confirm the deletion." Deleting frees a custom slot. — [How many voice slots do I get per tier](https://elevenlabs.io/docs/help-center/account/general/how-many-voice-slots-do-i-get-per-tier-and-how-can-i-increase-it)
- Agents retention is a different setting: default 2 years for transcripts and recordings, any day count, `-1` for unlimited, `0` for scheduled deletion. That is the Agents product, not the TTS history. — [Agents retention](https://elevenlabs.io/docs/eleven-agents/customization/privacy/retention)

### Inferences

- Before any real subject's audio is uploaded, turn off "Improve the models for everyone" on the paid workspace. Enterprise ZRM is the stronger switch, and it is not on Starter.
- Keep the source recordings in Posthumous object storage. Treat ElevenLabs as a processor that may keep derived voice data for up to 3 years after the last interaction, even after an opt-out of training.
- Call `DELETE /v1/voices/{voice_id}` when a user removes a twin. Also delete the local samples. Do not tell the user the ElevenLabs samples are proven gone.
- Do not send memorial transcripts or clone audio to the ElevenLabs web UI if the privacy story depends on ZRM. ZRM does not cover the UI, and this product will not be on Enterprise at launch.

### Gaps

- Whether `DELETE /v1/voices/{voice_id}` deletes stored samples, embeddings, and backups, and on what clock, is not in the delete reference.
- The ZRM table row for voice-clone uploads was not captured. Do not assume IVC samples are zero-retention. The music-finetune exception shows that material needed to keep a voice is stored on purpose.
- No retention period was found for TTS request history on non-ZRM accounts, beyond the privacy policy's general rule and the 3-year voice-data cap.

## Conversational Agents, and whether they fit this product

### Takeaway

Agents can call a custom OpenAI-compatible LLM, including a server Posthumous runs. They still own the conversation, inject system tools, and bill a speech pipeline. They are a poor fit for a product that must keep its own router, its own grounding, and model calls with no tools.

### Cited Findings

- "Custom LLM allows you to connect your conversations to your own LLM via an external endpoint." The server must implement Chat Completions (`/v1/chat/completions`) or Responses (`/v1/responses`) and return SSE (`Content-Type: text/event-stream`). "A custom LLM can't be used with a Realtime model." Bring-your-own OpenAI key is the other option. — [Integrate your own model](https://elevenlabs.io/docs/eleven-agents/customization/llm/custom-llm)
- Configured system tools are added to the `tools` parameter. Documented tools include end call (`reason` required, `message` optional), language detection (`reason`, `language`), and skip turn. ElevenLabs executes those tool calls. — [Integrate your own model](https://elevenlabs.io/docs/eleven-agents/customization/llm/custom-llm)
- Agents speech pricing on the API page: "Speech Engine" USD 0.08 per minute. Separately, the Realtime speech-to-speech API is USD 0.08 per minute of connected audio plus LLM tokens. Realtime v1 Mini: USD 0.20 per 1M input tokens and USD 6.00 per 1M output tokens. Realtime v1 Max: USD 1.80 and USD 9.00. Extra concurrency: USD 0.16 per minute. — [API pricing](https://elevenlabs.io/pricing/api)
- A marketing extract on the Pro plan listed "1,100 min Conversational AI" next to 600k credits. That figure was not restated as an API credit formula. — [Clone your voice](https://join.elevenlabs.io/voice-cloning)
- Agents pronunciation locators and a separate 2-year conversation retention default exist, so a conversation stored inside Agents is not the same object as a TTS request. — [Agents pronunciation dictionaries](https://elevenlabs.io/docs/eleven-agents/customization/voice/pronunciation-dictionary); [Agents retention](https://elevenlabs.io/docs/eleven-agents/customization/privacy/retention)

### Inferences

- Posthumous should not put the memorial dialogue inside ElevenAgents. The router must cite approved evidence and must not be given tools. Agents will send tools and will decide when to call them.
- A custom LLM endpoint would also force the router to speak OpenAI SSE and to accept ElevenLabs' tool list. That is a second contract around the router, not a thin TTS adapter.
- Cost to compare at launch: one talk turn is STT seconds at USD 0.22/hour plus TTS characters at USD 0.04 or 0.08 per 1,000, with the LLM billed by the existing router. Agents would add about USD 0.08 per minute of speech engine, or the realtime speech-to-speech price, on top of an LLM the product does not control unless the custom endpoint is used.
- Use Agents only if the product later wants ElevenLabs to own turn-taking, barge-in, and telephony. That is a different architecture.

### Gaps

- A full Agents credit table (included minutes per plan, and the credit debit per minute) was not extracted cleanly from the pricing page. The USD 0.08/minute Speech Engine line is the firm number.
- Server-tool configuration beyond the system tools named above was not fetched. "Server tools" as a customer webhook were not confirmed on the custom-LLM page.

## Terms: prohibited cloning, multiple accounts, and commercial use on Free

### Takeaway

The 9 October 2026 Prohibited Use Policy is the controlling text. Commercial use on Free is prohibited. Multiple accounts to abuse free plans are prohibited. Cloning a living person needs explicit informed consent. Cloning a deceased person is prohibited when it is likely to cause harm or infringes post-mortem rights.

### Cited Findings

- Policy header: "Last Updated: 09 October 2026." It applies to products built with ElevenLabs technology, including Input and Output. "Attempting to violate this Policy is itself a violation." — [Prohibited Use Policy](https://elevenlabs.io/use-policy)
- Section 3, full clause: "Cloning, synthesizing, or impersonating the voice, identity, or likeness of any living individual without their explicit and informed consent or other valid authorization, or of any deceased individual in a manner that is reasonably likely to cause harm or infringes applicable post-mortem rights." — [Prohibited Use Policy](https://elevenlabs.io/use-policy)
- Section 12, commercial use: "Using our Services for commercial purposes on a free plan." — [Prohibited Use Policy](https://elevenlabs.io/use-policy)
- Section 12, multiple accounts: "Manipulating credits or tokens, creating multiple accounts to abuse free plans or evade enforcement, or artificially inflating Voice Library rewards." — [Prohibited Use Policy](https://elevenlabs.io/use-policy)
- Section 8, related: "Engaging in or facilitating coordinated, automated, or large-scale activity intended to evade limits or controls we apply to individual accounts." Also: "Accessing or using another person's account, key, or credential without authorization, or sharing credentials except as expressly permitted." — [Prohibited Use Policy](https://elevenlabs.io/use-policy)
- Section 12 also prohibits making the service available to end users "on terms more permissive than those that apply to you," and using Output "to develop, train, fine-tune, or improve any AI model." — [Prohibited Use Policy](https://elevenlabs.io/use-policy)
- Section 9: the customer must not use the service in a way that is prohibited or high-risk under applicable AI law, "including the European Union's Artificial Intelligence Act, Regulation (EU) 2024/1689." — [Prohibited Use Policy](https://elevenlabs.io/use-policy)
- Starter marketing line includes "Commercial License" and "Instant Voice Cloning." Creator marketing includes commercial use of a professional clone. — [Clone your voice](https://join.elevenlabs.io/voice-cloning)
- Enforcement can remove content, restrict, suspend, or terminate access. Appeals are via the contact link on the policy page. — [Prohibited Use Policy](https://elevenlabs.io/use-policy)

### Inferences

- The six free keys are a policy problem if they are used to multiply the 10,000-credit or 4.5-hour allowance, or to evade a voice-slot or concurrency cap. Implement against one key. Switch that key to Starter when IVC is turned on.
- If the memorial is offered as a paid product, Free is the wrong plan even for experiments that users can hear. Starter is the first plan that advertises a commercial licence and IVC.
- The app's terms to end users cannot be looser than ElevenLabs' policy. The consent screen for a living person, and the harm / post-mortem check for a deceased person, have to exist in the product, because the IVC API does not ask.

### Gaps

- `elevenlabs.io/terms-of-use` was not fetched as a separate page. The clauses above are from the Prohibited Use Policy, which the policy says applies together with the customer agreement.
- "Commercial purposes" is not defined on the fetched policy page. A private unpaid prototype is not clearly classified. A product that charges, or that is offered to the public, should assume it is commercial.
- No primary page said that holding several free accounts is allowed when each stays inside its own quota. The prohibition is aimed at abuse and evasion, not at the mere existence of a second account. Pooling them for one product is the risky case.
