# Free voice cloning and TTS for a serverless memorial app

Research date: 1 December 2026. Web research only. No API was called. No keys are recorded. Claims older than 2025 are marked. Vendor marketing is labelled as such. "Inference" means a conclusion from the cited facts, not a measured test.

Product constraints used as the filter: Next.js 16 on Vercel serverless (Fluid, us-east-2, no GPU); English and Vietnamese; Vietnamese tone errors are a fail; zero-shot clone from a short sample; first audio of a short sentence under about 1.5 s; the free path must last until ElevenLabs Instant Voice Cloning is on a paid plan. ElevenLabs free keys cannot clone (given by the product owner; not re-tested here).

## Which NVIDIA speech models can clone a voice, and can a free nvapi key call them in production?

### Takeaway

Magpie TTS Zeroshot is the only current NVIDIA model that both clones a voice and lists Vietnamese. A free `nvapi-` key can reach a hosted trial of it, but that trial is not a production licence, the call is gRPC on NVIDIA Cloud Functions rather than `integrate.api.nvidia.com`, and even a paid NVIDIA AI Enterprise licence bars offering a voice-resembling TTS app to third parties. Do not make NVIDIA the durable voice path for Posthumous.

### Cited Findings

- The API catalog lists `magpie-tts-zeroshot` as a "Free Endpoint": "Expressive and engaging text-to-speech, generated from a short audio sample." The models index shows it last updated 12 June 2025, with about 14K API calls in the prior 30 days at the time of that page. `magpie-tts-multilingual` is listed as "Downloadable", not as a free endpoint. — [build.nvidia.com zeroshot](https://build.nvidia.com/nvidia/magpie-tts-zeroshot); [TTS models index](https://build.nvidia.com/models?label=nim%2CTTS)
- The hosted playground tells the user to record the sentence "I consent to use my voice to create a synthetic voice." It asks for a clear sample, no background noise, 5 seconds maximum, no long pauses, and "Spoken in English." — [build.nvidia.com zeroshot](https://build.nvidia.com/nvidia/magpie-tts-zeroshot)
- The same page says inputs and outputs "will be recorded" to provide the trial and improve NVIDIA products, and "Do not upload any confidential information or personal data unless expressly permitted." It also says that if a demo "necessarily requires the input of personal data, logging for product development purposes will be turned off." — [build.nvidia.com zeroshot](https://build.nvidia.com/nvidia/magpie-tts-zeroshot)
- The catalog model card (version `magpie-tts-zeroshot v1`, runtime "Riva 2.19.0 or greater") describes outputs as female or male for English-US, plus character encoding for French, and says "This model is ready for commercial use" under the NVIDIA AI Foundation Models Community License. It also says "This trial is governed by the NVIDIA API Trial Terms of Service." Output is mono 16-bit PCM WAV at 22.05 kHz, 20 second maximum. The card's language description does not mention Vietnamese. — [zeroshot model card](https://build.nvidia.com/nvidia/magpie-tts-zeroshot/modelcard)
- Current self-host docs (`docs.nvidia.com/nim/speech/latest`, fetched 1 Dec 2026) contradict that older card. Magpie TTS Zeroshot supports 12 languages including Vietnamese (`vi-VN`): en-US, es-US, fr-FR, de-DE, zh-CN, vi-VN, it-IT, hi-IN, ja-JP, ar-XA, pt-BR, ko-KR. Modes: streaming and offline. Reference: 16-bit mono WAV, 22.05 kHz or higher, 3–10 seconds (aim about 5). Voice name for a clone: `Magpie-ZeroShot-Multilingual` (no gender suffix) plus `audio_prompt`. Built-in voices `Magpie-ZeroShot-Multilingual.Female` and `.Male` ignore the clone. Quality `prompt_quality` / `--zero_shot_quality` is 1–40, default 20. The reference transcript field is accepted and ignored. GPU memory 13.06 GB at `batch_size=8`. — [voice cloning](https://docs.nvidia.com/nim/speech/latest/tts/voice-cloning.html); [HTTP API](https://docs.nvidia.com/nim/speech/latest/reference/api-references/tts/http-tts.html); [support matrix](https://docs.nvidia.com/nim/speech/latest/reference/support-matrix/tts.html)
- Self-host HTTP is `POST /v1/audio/synthesize` as `multipart/form-data` on port 9000: fields `text` (max 2,000 characters after normalisation), `language` (BCP-47, examples include `vi-VN`), `voice`, `sample_rate_hz` (default 22050), `encoding` (`LINEAR_PCM` only), `audio_prompt` (WAV file), `audio_prompt_transcript` (ignored), `prompt_quality`. Response is `audio/wav`. gRPC is port 50051 via `nvidia-riva` `talk.py` (`--zero_shot_audio_prompt_file`, `--stream`). WebSocket realtime client exists; the prompt overrides the built-in voice. — [HTTP API](https://docs.nvidia.com/nim/speech/latest/reference/api-references/tts/http-tts.html); [voice cloning](https://docs.nvidia.com/nim/speech/latest/tts/voice-cloning.html)
- "Every cloned clip carries an inaudible Perth watermark identifying it as machine-generated, and watermarking cannot be disabled." — [voice cloning](https://docs.nvidia.com/nim/speech/latest/tts/voice-cloning.html)
- Self-host access is gated. "Magpie TTS Zeroshot requires access approval." The container is `nvcr.io/nim/nvidia/magpie-tts-multilingual` with `NIM_TAGS_SELECTOR=name=magpie-tts-zeroshot`. Omitting `name` loads Multilingual, which has no zero-shot voice. Hardware for the current NIM: NVIDIA GPU compute capability 8.0 or higher and at least 16 GB VRAM. — [deploy](https://docs.nvidia.com/nim/speech/latest/tts/deploy-tts-model.html); [support matrix](https://docs.nvidia.com/nim/speech/latest/reference/support-matrix/tts.html)
- Older pinned docs still describe a different product. Speech NIM 26.02 and 26.05 list Magpie TTS Zeroshot and Magpie TTS Flow as English-only. Flow is offline-only, needs the prompt transcript, and is also approval-gated. 26.05 GPU figures are much smaller (zeroshot about 4.8 GB). The 26.11 deploy page matches "latest": zeroshot is 12 languages inside the multilingual container. — [26.05 support matrix](https://docs.nvidia.com/nim/speech/26.05.0/reference/support-matrix/tts.html); [26.02 overview](https://docs.nvidia.com/nim/speech/26.02.0/tts/index.html); [26.11 deploy](https://docs.nvidia.com/nim/speech/26.11.0/tts/deploy-tts-model.html)
- Forum evidence (Oct 2025–Aug 2026) shows the self-host approval form rejects some independent developers for a personal email or for lacking an "NVIDIA contact person." One applicant was later granted access; another was told to apply again. — [NVIDIA forum thread](https://forums.developer.nvidia.com/t/request-for-access-riva-tts-magpie/348768)
- Hosted cloud synthesis, per NVIDIA's own skill doc, is not the OpenAI-compatible chat URL. Server: `grpc.nvcf.nvidia.com:443` with `--use-ssl`. Auth: `authorization: Bearer <NVIDIA_API_KEY>` metadata, plus `function-id` metadata. Function IDs rotate; resolve them from `GET https://api.nvcf.nvidia.com/v2/nvcf/functions?visibility=public,authorized` and do not hardcode. The build.nvidia.com API tab is JavaScript-rendered. — [NVIDIA skills TTS reference](https://github.com/NVIDIA/skills/blob/7149a886d50da8db72cdc1f20ff01cefeadfe6a9/skills/nemotron-speech/references/tts.md)
- A third-party client (not NVIDIA) maps `magpie-tts-zeroshot` to function id `55cf67bf-600f-4b04-8eac-12ed39537a08`, `magpie-tts-multilingual` to `877104f7-e885-42b9-8de8-f6e4c6303969`, and `chatterbox-multilingual-tts` to `ddacc747-1269-4fab-bfd9-8f593dead106`, and posts protobuf to `https://grpc.nvcf.nvidia.com/nvidia.riva.tts.RivaSpeechSynthesis/Synthesize` with header `function-id`. Treat those IDs as an unverified snapshot. — [OmitNomis/Alvus tts.go](https://github.com/OmitNomis/Alvus/blob/main/tts.go)
- Credits are gone. NVIDIA staff, 10 Sep 2025: "We no longer use a credit-based system for build.nvidia.com. This has been replaced by rate limits for trial usage." Limits "vary for each model, and we do not publish those." The account menu at the top right of build.nvidia.com shows the account's maximum. Staff, 17 Sep 2025: creating a key is the trial; "The trial period is not limited by a time period"; production needs NVIDIA AI Enterprise. The NIM FAQ defines production as any use other than development, testing, research or evaluation, "including activity serving real end-users," and says catalog rate limits are sized for evaluation only, with possible long waits under load. — [forum, credits removed](https://forums.developer.nvidia.com/t/request-more-4-000-credits-option-on-build-nvidia-com/344567); [NIM FAQ](https://forums.developer.nvidia.com/t/nvidia-nim-faq/300317)
- "40 RPM" is a forum report, not a published NVIDIA number. A secondary write-up (28 Nov 2026) says a May 2026 moderator referred to "the 40 rpm rate limit" and that free accounts cannot get a raise. Another secondary page (16 Oct 2026) says a 8 Jun 2026 forum reply called 40 RPM a global hard cap, and that the reply's role was unclear. — [klymentiev, 28 Nov 2026](https://klymentiev.com/blog/nvidia-nim-free-credits); [Aliteq, 16 Oct 2026](https://aliteq.com/nvidia-build-free-hosted-models)
- API Trial Terms, version date 19 Sep 2025, still describe optional Credits, and say access is "for limited trial purposes only and without use of the API Service or Generated Content in production." Without a subscription, use is "internal testing and evaluation purposes, not in production." Pre-release services can be withdrawn. The PDF is older than the staff post that ended credits, so the credit clauses and the no-production clause are not equally current: the no-production clause matches the later FAQ. — [API Trial Terms PDF](https://assets.ngc.nvidia.com/products/api-catalog/legal/NVIDIA%20API%20Trial%20Terms%20of%20Service.pdf)
- AI Product Terms, last modified 15 Apr 2026: a "Custom TTS Application" is "a custom text-to-speech application that enables the creation of synthetic voice output that resembles an input voice." "Customer may create a Custom TTS Application for their own use but cannot offer it as a service to third parties or distribute it as part of a Customer Product." The customer must have rights to the content. Workstation NIM on an RTX PC is allowed without a subscription only if it is not a kiosk, server, or system that serves multiple users. — [AI Product Terms](https://www.nvidia.com/en-us/agreements/enterprise-software/product-specific-terms-for-ai-products/)
- Magpie TTS Multilingual (no cloning) does include Vietnamese stock voices, for example `Magpie-Multilingual.VI-VN.Long` and emotion variants, plus Jason, Louise, Pascal, Isabela, Siwei, Ray, Sofia, Mia, Phung. The multilingual model card lists Vietnamese training sources (InfoRe-1, internal Riva speakers, internal internet-scale data) and says the model is ready for commercial use under the community licence, runtime Riva 2.15.0. That card is a weights/NIM licence statement, not a grant to serve the hosted trial to end users. — [support matrix](https://docs.nvidia.com/nim/speech/latest/reference/support-matrix/tts.html); [multilingual model card](https://build.nvidia.com/nvidia/magpie-tts-multilingual/modelcard)
- Chatterbox TTS Multilingual is also in the current TTS NIM, MIT-licensed, community model, streaming and offline. Its locale table has no `vi-VN`. NVIDIA notes non-English pronunciation problems. GPU memory is about 45 GB at batch 8. Hosted use is under the API trial terms. — [support matrix](https://docs.nvidia.com/nim/speech/latest/reference/support-matrix/tts.html)
- No independent Vietnamese listening test, tone-error rate, or time-to-first-audio figure for hosted Magpie Zeroshot was found. The multilingual model card's dataset names are not a quality score.

### Inferences

- Three NVIDIA regimes must not be collapsed. (1) Hosted `nvapi-` trial: callable, evaluation only, inputs may be logged, gRPC NVCF. (2) Self-host NIM: needs an approved NGC pull, a GPU Posthumous does not have, and for production an AI Enterprise subscription. (3) Even under AI Enterprise, a product that speaks in a user's reference voice is a Custom TTS Application and cannot be offered to third parties on the published terms. Posthumous is that product. A special contract would be required; none is published.
- The playground line "Spoken in English" and the v1 model card (English/Spanish/French) are older or narrower than `docs.../latest`, which lists `vi-VN`. Until someone calls the live function with `language-code vi-VN`, Vietnamese on the hosted endpoint is documented for the current container and not proven for the catalog endpoint. The 5-second playground cap and the 3–10 second container spec also disagree.
- `integrate.api.nvidia.com` (OpenAI-compatible) does not reach these speech models. A Node serverless function must speak gRPC or HTTP/2 gRPC-web to `grpc.nvcf.nvidia.com:443`, with a fresh function id. That is workable in a Node Fluid function and awkward to keep warm. No published hosted latency meets or misses the 1.5 s budget.
- Perth watermarking on every clone is a product constraint, not a bug. It cannot be turned off in the documented NIM.
- Magpie TTS Flow is the wrong model for this app: English, offline, transcript required, approval-gated, and it appears in older docs more clearly than in the current "latest" matrix, which no longer lists Flow as a separate row.

### Gaps

- The live function id, the exact RPM shown in the account menu, and whether the hosted function accepts `vi-VN` and a non-English prompt were not measured. NVIDIA says the API tab is not fetchable without a browser, and this task forbade calling the API.
- No public Vietnamese MOS, tone-accuracy study, or watermark-audibility test for Magpie Zeroshot was found.
- The approval-form URL is a link inside the docs ("this form" / "Apply for access") and was not opened as a standalone page.
- Whether the "personal data logging off" sentence applies to API calls, or only to the web demo, is not stated.

## Which other hosted APIs clone a voice on a free or near-free tier, in English and Vietnamese?

### Takeaway

Fish Audio `s2.1-pro-free` is the only hosted API that, on documents still live on 1 Dec 2026, offers instant cloning, names Vietnamese, and has a $0 model id. It has no SLA, its own blog's last free-window date was 30 Nov 2026, and commercial use is qualified. Cartesia clones on the free plan and documents Vietnamese, but the free plan is for evaluation and personal use and covers roughly half an hour of speech a month. Every other named vendor is paid, approval-gated, shut down, or does not clone.

### Cited Findings

**Fish Audio**

- API price table, fetched 1 Dec 2026: `s2.1-pro-free` is $0.00 per million UTF-8 bytes. `s2.1-pro` and `s2-pro` are $15. Pay-as-you-go concurrency is 5 in-flight requests. `s1` is deprecated and, after 31 Dec 2026, requests that say `s1` are served and billed as `s2.1-pro`. — [pricing and rate limits](https://docs.fish.audio/developer-guide/models-pricing/pricing-and-rate-limits)
- HTTP: `POST https://api.fish.audio/v1/tts`, header `Authorization: Bearer`, header `model: s2.1-pro-free`, JSON body `text` and `format`. A 402 means the model needs credit; the docs say a $0 balance must use `s2.1-pro-free`. — [quick start](https://docs.fish.audio/developer-guide/getting-started/quickstart)
- Instant clone: pass `references` of audio bytes plus an exact transcript. Nothing is stored. Best with a clean 10–30 s sample. Persistent clone: `POST https://api.fish.audio/model` multipart (`type=tts`, `voices`, `train_mode=fast`, optional `texts`), then send `reference_id` on later TTS calls. Samples: wav, mp3, m4a, opus; "at least 10 seconds"; a minute or two is better. `enhance_audio_quality` defaults on. — [one-shot vs persistent](https://docs.fish.audio/developer-guide/sdk-guide/cookbook/oneshot-vs-persistent-cloning); [voice cloning](https://docs.fish.audio/features/voice-cloning); [TTS feature](https://docs.fish.audio/features/text-to-speech)
- Vendor blog (Shijia Liao, June 2026, with later date stamps in the body): model `s2.1-pro-free`; no hard character cap; fair use; no SLA; no latency guarantee; "Requests may be used to improve model quality"; "Some commercial scenarios may have restrictions. Products generating more than $1M ARR should contact us." The same page stacks free-window updates whose last line is "Free access is available through November 30, 2026." It claims ~70 ms TTFA in one section and ~90 ms in another (vendor measurement, not independent). FAQ names Vietnamese in an 83-language list and says cloning "works across all 83 supported languages" (vendor). The FAQ also says the free model "is designed for development, prototyping, and evaluation" and that production commercial use with full licensing, SLA, and no data retention is the paid plan. — [S2.1 Pro free blog](https://fish.audio/blog/s2-1-pro-free-api/)
- A separate consumer plan page is not the API. It lists a $0 website plan with 8,000 credits, about 7 minutes, 500 characters, 3 public voice slots, "Enhanced voice cloning," and "Commercial use" in one block, then the FAQ says "Free plan users can only use generated content for personal, non-commercial projects." — [fish.audio/plan](https://fish.audio/plan/)
- Agent language list includes `vi` Vietnamese among 52 speaking languages. That page is the agent product, not a tone-quality study. — [agent voice and language](https://docs.fish.audio/agents/build/voice-language)

**Cartesia**

- Clone: `POST https://api.cartesia.ai/voices/clone`, multipart `clip` (max 16 MB; flac, mp3, mpeg, mpga, oga, ogg, wav, webm), `name`, `language`. Required header `Cartesia-Version` (example and default in the spec: `2026-08-14`). `language` enum includes `vi`. Auth is an API key. — [clone API](https://docs.cartesia.ai/api-reference/voices/clone)
- Instant clone guidance: 10 seconds is enough; up to 60 seconds for accent on Sonic 3.6 and newer; older models use only the first 10 seconds. One speaker, quiet, record in a language the speaker actually speaks. Each clone is one language; other languages are added with the Add Voice Accents API. — [clone voices](https://docs.cartesia.ai/build-with-cartesia/capability-guides/clone-voices)
- Sonic 3.6 (`sonic-3.6`, stable snapshot `sonic-3.6-2026-08-27`, released 27 Aug 2026) lists 44 languages including `vi`. Dated snapshots do not change. — [Sonic 3.6](https://docs.cartesia.ai/build-with-cartesia/tts-models/latest)
- Pricing page: Free is $0 and 20K credits per month. Credits: Sonic is 1 credit per character, "about 750 to 800 credits per minute." Pro voice-clone slots: Free and Pro have none; Startup 2; Scale 4. The comparison grid is visually collapsed in text extraction, so which checkmarks sit on Free versus the $5 tier is not reliable from that scrape alone. — [pricing](https://www.cartesia.ai/pricing)
- Product page, clearer on the free-plan licence: "Free: for evaluation and personal use, includes 20K credits and access to Sonic, the API, voices, and Instant Voice Cloning. Paid self-serve plans: for teams shipping to production, includes commercial usage rights." Cloning requires verified speaker consent. Cloning without permission, including public figures, is prohibited. — [Sonic product](https://www.cartesia.ai/sonic)
- Vendor latency claim: "first audio in under 90ms" (model-side marketing). Independent Coval benchmark, last run 30 Nov 2026, 30-day window: Sonic 3.6 mean time to first audio 283 ms (p50 273 ms, p95 337 ms, max 485 ms, 666 samples), mean network round trip 161 ms, word error rate 1.3%. Coval says this does not score clone similarity, and the `sonic-3.6` alias can move. — [Sonic product](https://www.cartesia.ai/sonic); [Coval](https://benchmarks.coval.ai/models/sonic-3.6)
- Streaming: WebSocket `wss://api.cartesia.ai/tts/websocket`. `max_buffer_delay_ms` defaults to 3000. Set it to 0 when the client sends a finished phrase, or the server may wait. Audio chunks are base64. — [buffering](https://docs.cartesia.ai/use-the-api/tts-websocket/buffering); [websocket reference](https://docs.cartesia.ai/api-reference/tts/websocket)

**Hume Octave**

- Access to the Octave TTS API and EVI ended 13 Nov 2026, 12:01 a.m. EST. Account data was to be deleted after that. Hume's remaining product is an Audio Decisions API, not speech synthesis. Older pricing (10,000 free characters, non-commercial, cloning) is historical. — [Purple Rocket, 13 Nov 2026, citing Hume changelog](https://voice.purplerocket.co/news/hume-ai-shuts-down-octave-evi-apis); [Stork, citing archived Hume changelog of 2 Oct 2026](https://www.stork.ai/blog/hume-ai-alternatives-2026)

**MiniMax**

- `POST https://api.minimax.io/v1/voice_clone` after a file upload. Audio 10 seconds to 5 minutes, mp3/m4a/wav, max 20 MB. Optional prompt clip under 8 seconds plus transcript. `language_boost` exists; the API overview lists Vietnamese as language 14 of 40. Voices are deleted if unused for speech within 7 days (168 hours). "Individual or enterprise verification is required" for cloning. — [voice clone API](https://platform.minimax.io/docs/api-reference/voice-cloning-clone); [API overview](https://platform.minimax.io/docs/api-reference/api-overview)
- Official price: rapid voice cloning is $1.50 per voice, charged when the clone is first used for synthesis, not at clone time. Preview characters bill at the selected model's rate. This is not a free clone. — [MiniMax pricing](https://platform.minimax.io/docs/pricing/overview)
- The consumer Audio site offers "5 free trials" on a Vietnamese TTS page and marketing text that a clone needs "as little as 10 seconds." That is a web trial, not the priced API. — [MiniMax Vietnamese TTS page](https://www.minimax.io/audio/text-to-speech/vietnamese)

**Google Chirp 3 Instant Custom Voice and Gemini**

- Official page fetched 1 Dec 2026: "Access to Instant Custom Voice is restricted to allow-listed users. To request access, contact a member of the sales team." Vietnamese (`vi-VN`) is in the supported-language table, with a fixed consent sentence: "Tôi là chủ sở hữu giọng nói này và tôi đồng ý cho Google sử dụng giọng nói này để tạo mô hình giọng nói tổng hợp." Reference and consent audio are each up to 10 seconds, single channel. REST: `POST https://texttospeech.googleapis.com/v1beta1/voices:generateVoiceCloningKey`, then synthesize with `voice_clone.voice_cloning_key`. The key is client-side. 10 keys per minute per project. An `en-US` key can transfer only to de-DE, es-US, es-ES, fr-CA, fr-FR, pt-BR — not to Vietnamese. A Vietnamese key must be made as `vi-VN`. — [Chirp 3 instant custom voice](https://docs.cloud.google.com/text-to-speech/docs/chirp3-instant-custom-voice)
- Secondary articles (Nov 2026) say the live page now refuses new access requests and points people to Gemini 3.8 TTS voice replication, labelled Preview, on the Agent Platform, not Cloud Text-to-Speech. The official HTML fetched for this note still shows the allow-list sentence above, not that newer banner. Both cannot be fully current. — [Bland comparison](https://www.bland.ai/compare/bland-speech-vs-google-custom-voice-cloning); [official page as fetched](https://docs.cloud.google.com/text-to-speech/docs/chirp3-instant-custom-voice)
- A Fish Audio blog claims Google's latest Gemini TTS models have no free usage (vendor comparison, June 2026). Not re-checked on a Google price page in this pass. — [Fish blog](https://fish.audio/blog/s2-1-pro-free-api/)
- The six existing Gemini API keys do not, on the evidence above, unlock Chirp 3 cloning.

**Azure Personal Voice**

- Personal voice is Limited Access. API access is "restricted to eligible customers and approved use cases" via an intake form. Not available on the Free (F0) tier. Needs a recorded consent statement plus a 5–90 second prompt. Microsoft says the result can speak about 100 languages. Training is "less than 5 seconds" after the audio is in. Custom neural voice is limited to Microsoft-managed customers. A May 2026 Microsoft Q&A answer (not a Microsoft employee) says review is often 5–10 business days and that demo access and API access are separate forms. — [personal voice overview](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/personal-voice-overview); [create project](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/personal-voice-create-project); [limited access](https://learn.microsoft.com/en-us/azure/foundry/responsible-ai/speech-service/text-to-speech/limited-access); [Q&A](https://learn.microsoft.com/en-us/answers/questions/5904461/limited-access-form-filling)

**OpenAI**

- Voices from a recording are "limited to eligible customers." OpenAI Support, 26 Oct 2026: access is for eligible or approved customers; request it through Sales or an account director. Prompt-designed voices are generally available but work only with GPT-Live, not the speech endpoint. Recording path: `POST /v1/audio/voice_consents` then `POST /v1/audio/voices` with the sample (60 seconds or less) and consent id. At most 20 recording-voices per organisation. Not a free general-access clone. — [custom voices](https://developers.openai.com/api/docs/guides/custom-voices); [forum](https://community.openai.com/t/how-do-i-request-custom-voice-api-access-after-the-enterprise-only-requirement-was-removed/1394037)

**PlayHT**

- Shut down. Meta acquired PlayAI (TechCrunch/Bloomberg, July 2025). A partner changelog dated 30 July 2025 said the Voice API was deprecated. Cartesia says `play.ht` and `api.play.ht` no longer resolved on 5 Nov 2026. The Internet Archive copy of the homepage on 6 Jan 2026 said "We have shut down the service." The often-cited last day, 31 Dec 2025, comes from third parties, not a PlayHT announcement found in this pass. — [Cartesia migration](https://www.cartesia.ai/migrate/playht); [VocalLab, 20 Nov 2026](https://www.vocallab.ai/blog/what-happened-to-playht)

**Resemble AI**

- Resemble's own Chatterbox page, updated as of August 2026: "Chatterbox and Dramabox are retired commercially" and "Resemble AI does not sell text-to-speech, voice cloning, or any other voice AI product." The GitHub repo is an unmaintained MIT archive. A secondary report cites the CEO on 13 Aug 2026. — [Resemble Chatterbox v3 post](https://www.resemble.ai/resources/chatterbox-multilingual-v3-tts-with-embedded-watermarking-for-25-languages); [GitHub](https://github.com/resemble-ai/chatterbox/); [Vidwip, 22 Oct 2026](https://vidwip.com/blog/resemble-ai-alternatives)

**Speechify**

- Free API: $0, no card, 500K characters a month of Simba 3.0/3.2, or 333K of Simba 3.5, then it pauses until next month. Catalog voices and streaming. Commercial use is listed on Free. Voice cloning is not on Free: a create returns HTTP 402 `voice_cloning_not_included`. Cloning starts at Starter, $10/month. Create is `POST https://api.speechify.ai/v1/voices` with a 10–30 s sample, a consent challenge id, and a recording of the speaker reading the challenge. Since 23 Sep 2026 the old name-and-email consent field is rejected on every API version. Simba 3.5 speaks a clone in "all 48" of its languages (vendor); this pass did not retrieve the 48-name list, so Vietnamese is not confirmed here. Region blocks return 403. — [pricing](https://speechify.ai/pricing/); [cloning marketing](https://speechify.ai/voice-cloning); [create voice](https://docs.speechify.ai/build/api-reference/v1/voices/post); [changelog 23 Sep 2026](https://docs.speechify.ai/build/changelog/2026/9/23)

**Deepgram**

- Aura, Aura-2, and Flux TTS are catalog voices. Docs describe model strings such as `aura-2-thalia-en` and `flux-*`, not a clone-from-sample API. Aura is English-only; Aura-2 is seven languages; Flux language comes from the voice name. No cloning feature was found. — [models](https://developers.deepgram.com/docs/tts-models-languages-overview); [Flux migration](https://developers.deepgram.com/docs/flux-tts/migrating)

### Inferences

- Rank for "can a Vercel function call it this week, with a clone, in Vietnamese, without a new contract": (1) Fish `s2.1-pro-free`, if a request still returns audio after 30 Nov 2026; (2) Cartesia free, for a personal/evaluation prototype only; (3) nothing else on this list.
- Fish's consumer FAQ ("personal, non-commercial") and the API blog ("some commercial scenarios may have restrictions", $1M ARR contact, evaluation-designed) are different products. A small commercial memorial app is in the grey zone the API FAQ does not clear. Data retention for model improvement also conflicts with a product rule that subject audio and transcripts must not be logged.
- Cartesia is the better latency and consent design, and the worse free-tier licence. 20,000 credits at 1 per character is about 25–27 minutes of audio a month. That can cover a private demo. It cannot carry a multi-user product. The 1.5 s budget is realistic on a reused WebSocket (independent p95 TTFA 337 ms, plus the hop from us-east-2) and unrealistic if every serverless invocation opens a new socket and the server buffer stays at 3000 ms.
- Re-uploading a 10–30 s reference on every Fish turn will spend a large part of the 1.5 s budget on the upload. A persistent `reference_id` is the only shape that can hit the target.
- Deceased speakers cannot record a live consent phrase. Speechify, Cartesia, Google, Azure, and OpenAI all want the speaker, or a rights holder, on a recording. That is a product problem, not only an API field. None of the free tiers publish a "memorial of a deceased person" use case.

### Gaps

- No independent Vietnamese tone evaluation for Fish S2.1 or Cartesia Sonic 3.6 was found. Vendor language lists are not tone accuracy.
- Fish WebSocket URL and chunk format were linked from the docs index and not fetched in full.
- Whether `s2.1-pro-free` still answers on 1 Dec 2026 was not tested. The price table still lists $0; the blog's last end date is the day before.
- Speechify's 48 language names, MiniMax's exact free API credit grant, and Gemini 3.8 voice-replication request fields were not retrieved from primary pages.
- Azure's approved-use-case list was not checked for memorial or deceased-person speech.

## Which open-weight models clone a voice, speak Vietnamese, and can run on a free hosted GPU?

### Takeaway

The only open model that is Vietnamese-first, clones from a few seconds, and carries a commercial licence is VieNeu-TTS v3 Turbo (Apache-2.0). It cannot run inside the Vercel function. Free GPU hosts that can run it are queue-limited demos, not a durable API. F5-TTS Vietnamese and viXTTS are non-commercial. Chatterbox's own Vietnamese numbers are too poor to ship, and the current code list may not include Vietnamese at all.

### Cited Findings

**VieNeu-TTS**

- GitHub: Apache-2.0. v3 Turbo is "the latest open-source version." v4 "is proprietary and will not be open-sourced" and is only on the VieNeu API / vieneu.io, because cloning is strong enough to misuse. v3 claims: trained from scratch (not a fine-tune of a non-commercial base), 48 kHz, instant clone from a 3–8 s clip with automatic denoise, OpenAI-compatible `POST /v1/audio/speech`, vendor benchmark "first audio in ~115 ms" and RTF about 0.01–0.02 batched on an RTX 3060, about 2× real time on CPU. — [GitHub](https://github.com/pnnbao97/VieNeu-TTS)
- Hugging Face model card: Apache-2.0 covers the weights, ONNX, and bundled preset voices; generated audio from those presets may be commercial. Cloning a private reference "is your responsibility" and needs the right to that person's voice. Training-set details are not public; the 10k-hour corpus is gated. — [VieNeu-TTS-v3-Turbo](https://huggingface.co/pnnbao-ump/VieNeu-TTS-v3-Turbo)
- PyPI `vieneu` 3.8.5 is Apache-2.0. — [PyPI](https://pypi.org/project/vieneu/)
- These speed and fidelity lines are the author's benchmarks and claims, not an independent tone study.

**F5-TTS Vietnamese**

- `hynt/F5-TTS-Vietnamese-ViVoice`: fine-tune of F5-TTS on about 1,000 hours (Vi-Voice, VLSP 2021–2023). Licence on the card: CC-BY-NC-SA-4.0, "Non-commercial research use only." Inference wants `--ref_audio` and `--ref_text`. The training repo (MIT code, not the weights) says reference clips should be clear and under 10 seconds, and that omitting `ref_text` falls back to Whisper large-v3-turbo, which "may not be accurately recognized" for Vietnamese and then harms synthesis. — [model card](https://huggingface.co/hynt/F5-TTS-Vietnamese-ViVoice); [GitHub](https://github.com/nguyenthienhy/F5-TTS-Vietnamese)
- A community write-up (not a paper) says the base F5-TTS, trained mainly on English and Chinese, "sings" Vietnamese tones wrongly, and treats the 1,000-hour fine-tune as the fix. It is not a controlled MOS. — [Hạnh Tinker](https://hanhtinker.com/clone-giong-noi-tieng-viet-0-dong-bang-f5-tts)
- Another checkpoint, `ticchien/F5-TTS-Vietnamese-Test`, is CC-BY-NC-4.0 and says best quality at 3–15 seconds of reference, Vietnamese only. — [HF card](https://huggingface.co/ticchien/F5-TTS-Vietnamese-Test)

**XTTS-v2 and viXTTS**

- `coqui/XTTS-v2` and `capleaf/viXTTS` are under the Coqui Public Model License: non-commercial only. Any direct or indirect payment from the model or its output is outside the grant. viXTTS is a fine-tune of XTTS-v2.0.3 on viVoice, 6-second clip, 18 languages including Vietnamese. Known limit on the card: "Subpar performance for input sentences under 10 words in Vietnamese." The HF licence file for viXTTS was verified "over 2 years ago" (before 2025). — [viXTTS README](https://huggingface.co/capleaf/viXTTS/blob/main/README.md); [CPML text](https://huggingface.co/capleaf/viXTTS/blob/main/LICENSE.txt); [XTTS-v2 card](https://huggingface.co/coqui/XTTS-v2)
- Coqui shut down in January 2024. Maintainers said in Jan 2024 they had no plan to relicense, and in a June 2025 discussion a maintainer wrote there is nobody left to sell a commercial licence. Code of the old toolkit is MPL; the weights are CPML. Fine-tunes stay under CPML. — [issue 3490](https://github.com/coqui-ai/TTS/issues/3490); [discussion 4304](https://github.com/coqui-ai/TTS/discussions/4304)

**Chatterbox**

- Current GitHub language dict (23 codes) does not include `vi`. The June 2026 v3 announcement does include Vietnamese and reports the author's CER, via Whisper large-v3, of 75.21% for Vietnamese and 70.90% for Korean, and says those two "are not at production quality." CER here is intelligibility against the script, not a tone test, and 75% is far from usable. v3 adds Perth watermarking. MIT licence. Repo unmaintained as of August 2026. NVIDIA's packaged Chatterbox also has no Vietnamese locale. The v3 blog list and the code list disagree; the code list is what a checkout will load. — [Resemble v3 post](https://www.resemble.ai/resources/chatterbox-multilingual-v3-tts-with-embedded-watermarking-for-25-languages); [GitHub](https://github.com/resemble-ai/chatterbox/); [mtl_tts.py](https://github.com/resemble-ai/chatterbox/blob/ed27b95e/src/chatterbox/mtl_tts.py); [NIM support matrix](https://docs.nvidia.com/nim/speech/latest/reference/support-matrix/tts.html)

**CosyVoice**

- Open-source Fun-CosyVoice 3 (Apache-2.0 repo): 9 languages (Chinese, English, Japanese, Korean, German, Spanish, French, Italian, Russian) and 18+ Chinese dialects. No Vietnamese in that list. Cross-lingual zero-shot cloning is claimed for those languages. — [GitHub](https://github.com/QwenAudio/CosyVoice/)
- Alibaba Cloud Model Studio's hosted CosyVoice HTTP API, updated 23 Nov 2026, has a separate language-hint list that does include `vi`. That is a paid cloud API, not the open 9-language checkpoint. — [Alibaba docs](https://www.alibabacloud.com/help/en/model-studio/cosyvoice-tts-http-api)

**IndexTTS**

- A licence review dated 2 Sep 2026: weights use the bilibili Model Use License, not Apache. Commercial use is allowed below a scale threshold (Chinese text controls: over 100 million MAU or annual revenue over RMB 100 million, a secondary reading of conflicting English/Chinese figures). Languages cited for IndexTTS-2.5: Chinese, English, Japanese, Spanish, Arabic. Vietnamese is not in that list. — [Francis Okafor, 2 Sep 2026](https://www.francisokafor.com/tools/compare/cosyvoice-vs-indextts-vs-voxcpm)

**Zonos, Spark-TTS, VibeVoice, Kokoro**

- Zonos v0.1: Apache-2.0 code and weights. Zero-shot from "a few seconds" in the README features, and 10–30 s in a Nov 2026 secondary summary. Languages in that summary: English, Japanese, Chinese, French, German. About 1.6B parameters, 6 GB+ VRAM. No streaming described. No Vietnamese found. — [GitHub](https://github.com/Zyphra/Zonos/); [secondary licence survey, 24 Nov 2026](https://www.aivoicebase.com/blog/best-open-source-text-to-speech-models)
- Spark-TTS-0.5B weights were changed from Apache-2.0 to CC-BY-NC-SA-4.0 on 7 Mar 2025 "due to the licensing terms of some training data." Non-commercial. Code may still be Apache. Zero-shot needs audio plus transcript. — [HF commit](https://huggingface.co/HKUSTAudio/Spark-TTS-0.5B/commit/88b6361e1cf7b2419a160223947fb8418cb40414)
- VibeVoice: MIT. Microsoft, 5 Sep 2025, removed the long-form VibeVoice-TTS code after misuse. README: "We do not recommend using VibeVoice in commercial or real-world applications." Realtime-0.5B is English-first; other languages are described as additional, not as Vietnamese cloning. — [GitHub](https://github.com/microsoft/vibevoice)
- Kokoro: Apache-2.0, about 82M parameters, preset voices, no cloning. — [secondary survey citing the model card, 24 Nov 2026](https://www.aivoicebase.com/blog/best-open-source-text-to-speech-models)

**Free hosted GPUs**

- Hugging Face ZeroGPU (docs current as fetched): daily GPU quota is 2 minutes unauthenticated, 5 minutes for a free account, 40 minutes for PRO. Queue is shared. Shorter declared durations rank higher. A free account may host at most 2 ZeroGPU Spaces. Quota is per visitor, including API calls into the Space. This cannot hold an interactive product: one cold queue plus a 5-minute daily cap misses 1.5 s and misses a day's users. — [ZeroGPU docs](https://huggingface.co/docs/hub/spaces-zerogpu)
- Gradio clients that call a ZeroGPU Space without the visitor `X-IP-Token` are treated as unauthenticated and hit the 2-minute cap. A server-side Vercel proxy would burn that cap unless it forwards the token. — [Gradio ZeroGPU client](https://gradio.app/docs/python-client/using-zero-gpu-spaces)
- Current free-credit balances for Replicate, fal, and Modal were not retrieved in this pass. They are irrelevant as a durable $0 production host even if a few dollars of credit remain: the app would need an always-warm GPU to make 1.5 s, and a scale-to-zero GPU cold start is typically many seconds (inference from how these platforms work; not measured here).

### Inferences

- Open weights do not remove the GPU. Posthumous has none. Putting VieNeu or F5 behind a ZeroGPU Space fails the latency target and the daily quota as soon as more than a few sentences are spoken.
- VieNeu v3 is the open model to self-host later, on a small always-on GPU, if Fish and Cartesia both fail a Vietnamese listening test. v4 may sound better and is not open and was not priced here.
- F5-TTS-Vietnamese is the strongest widely cited Vietnamese fine-tune and is legally unusable in a paid or revenue-seeking product. The MIT training code does not relicense the CC-BY-NC weights.
- viXTTS is the wrong licence and has a documented failure mode on short Vietnamese sentences, which is exactly the interactive reply shape.
- Do not use Chatterbox, CosyVoice open weights, IndexTTS, Zonos, Spark-TTS, VibeVoice, or Kokoro for this Vietnamese cloning requirement.

### Gaps

- No independent side-by-side of VieNeu v3 versus F5-TTS-ViVoice versus Fish versus Cartesia on Vietnamese tone was found.
- VieNeu.io / v4 API price, rate limit, and whether a free tier exists were not fetched.
- Fish Audio open-weight S2 licence and whether those weights include a Vietnamese cloning checkpoint equal to hosted S2.1 were not verified. The blog only says S2 "was released with open weights."
- Replicate, fal, and Modal current free allowances were not opened.
- Hugging Face Inference Providers were not shown to host VieNeu, F5, or Magpie. Absence here is "not found," not a proof they are absent.

## Which options are reliable enough to leave in production, and which are demos?

### Takeaway

None of the $0 options is a durable production dependency. Fish is the least-bad hosted free integration and can stop or change without notice. Cartesia and Speechify are reliable only after a paid plan. NVIDIA's free catalog is an evaluation service by contract. ZeroGPU is a demo queue.

### Cited Findings

- NVIDIA: trial terms forbid production use of the API and of its audio; staff say the trial has no fixed end date but production requires AI Enterprise; the catalog has no published SLA and the FAQ warns of long waits under load; self-host zeroshot is an approval form that has rejected personal emails; AI Enterprise still forbids offering input-voice TTS to third parties (15 Apr 2026 terms). — [Trial Terms](https://assets.ngc.nvidia.com/products/api-catalog/legal/NVIDIA%20API%20Trial%20Terms%20of%20Service.pdf); [FAQ](https://forums.developer.nvidia.com/t/nvidia-nim-faq/300317); [AI Product Terms](https://www.nvidia.com/en-us/agreements/enterprise-software/product-specific-terms-for-ai-products/); [forum access](https://forums.developer.nvidia.com/t/request-for-access-riva-tts-magpie/348768)
- Fish: price table still shows a $0 model id; the vendor says no SLA, no latency guarantee, fair-use throttling, possible training on requests, and a free window whose last published end was 30 Nov 2026. Concurrency on the $0 API plan is 5. — [pricing](https://docs.fish.audio/developer-guide/models-pricing/pricing-and-rate-limits); [blog](https://fish.audio/blog/s2-1-pro-free-api/)
- Cartesia: SOC 2 Type II is claimed on the pricing page. Free plan has no overages, so requests stop at zero credits. Paid plans have published overage rates. Free is described as evaluation and personal use. — [pricing](https://www.cartesia.ai/pricing); [Sonic](https://www.cartesia.ai/sonic)
- Speechify free TTS is a real monthly allowance with commercial use, and cloning returns 402 until Starter ($10). That is a reliable catalog-voice API, not a free clone. — [pricing](https://speechify.ai/pricing/)
- ZeroGPU free quota is 5 minutes of GPU a day per account, queued, reset 24 hours after first use. — [ZeroGPU](https://huggingface.co/docs/hub/spaces-zerogpu)
- Hume (13 Nov 2026), PlayHT (domain dead by Nov 2026), and Resemble commercial voice (Aug 2026) show that "free forever" voice APIs get shut. Any free primary needs a second provider behind a flag. — [Hume](https://voice.purplerocket.co/news/hume-ai-shuts-down-octave-evi-apis); [PlayHT](https://www.cartesia.ai/migrate/playht); [Resemble](https://www.resemble.ai/resources/chatterbox-multilingual-v3-tts-with-embedded-watermarking-for-25-languages)

### Inferences

- "Reliable" here means: a paid contract or a model you run yourself, a written commercial grant, Vietnamese you have heard, and a warm connection so p95 stays under 1.5 s. On 1 Dec 2026 that set is empty at $0.
- Fish can be the bridge. It is not the system of record. Store the reference audio in the app's own S3-compatible bucket. Keep the provider voice id as a cache. Recreate the clone elsewhere without asking the user for a new sample.
- Do not route memorial audio through a provider whose terms allow training on the upload, unless the product policy is changed. Fish's blog states that retention. NVIDIA's trial page states logging. This is a reason to switch, not only a footnote.

### Gaps

- No status page, uptime history, or incident record was reviewed for Fish or Cartesia.
- Vercel Fluid connection reuse against Fish HTTP and Cartesia WebSocket was not timed.

## What should Posthumous use until ElevenLabs is paid?

### Takeaway

Use Fish Audio `s2.1-pro-free` as the free primary, with a persistent voice id, and treat it as revocable. Use Cartesia Sonic 3.6 as the integration fallback for latency and Vietnamese coverage, knowing the free plan is personal/evaluation only and about 20K credits a month. Leave NVIDIA for an internal English trial, not the user-facing voice. Switch to paid ElevenLabs when the Fish window ends, when a Vietnamese listening test fails tones, when fair-use throttling breaks 1.5 s, or when training-on-uploads is unacceptable. Self-host VieNeu-TTS v3 only if a small always-on GPU appears and both hosted voices fail the tone test.

### Cited Findings

Integration facts below are restated from the sections above. They are not new sources.

- Fish create: `POST https://api.fish.audio/model` with `Authorization: Bearer`, form fields `type=tts`, `title`, `visibility=private`, `train_mode=fast`, `voices=@sample.wav`, optional `texts`. Response includes `_id`. Speak: `POST https://api.fish.audio/v1/tts` with headers `Authorization: Bearer` and `model: s2.1-pro-free`, JSON `{"text","reference_id","format":"mp3"}`. One-shot instead puts `references: [{audio, text}]` on the TTS body. Streaming is documented; the socket URL was not copied in this pass. — [cloning](https://docs.fish.audio/features/voice-cloning); [quick start](https://docs.fish.audio/developer-guide/getting-started/quickstart)
- Cartesia create: `POST https://api.cartesia.ai/voices/clone`, `Authorization: Bearer`, `Cartesia-Version: 2026-08-14`, form `clip`, `name`, `language` (`en` or `vi`). Speak on `wss://api.cartesia.ai/tts/websocket` with `model_id: "sonic-3.6"` (pin `sonic-3.6-2026-08-27` if the voice must not drift), `voice.id`, `transcript`, `language`, `max_buffer_delay_ms: 0` for a finished short sentence. — [clone](https://docs.cartesia.ai/api-reference/voices/clone); [websocket](https://docs.cartesia.ai/api-reference/tts/websocket); [buffering](https://docs.cartesia.ai/use-the-api/tts-websocket/buffering)
- NVIDIA, if used only as a lab check: resolve function id from `GET https://api.nvcf.nvidia.com/v2/nvcf/functions`, then gRPC `grpc.nvcf.nvidia.com:443`, metadata `function-id` and `authorization: Bearer`, voice `Magpie-ZeroShot-Multilingual`, language `en-US` first and `vi-VN` only as a test. Do not send this path to end users. — [NVIDIA skill](https://github.com/NVIDIA/skills/blob/7149a886d50da8db72cdc1f20ff01cefeadfe6a9/skills/nemotron-speech/references/tts.md); [trial terms](https://assets.ngc.nvidia.com/products/api-catalog/legal/NVIDIA%20API%20Trial%20Terms%20of%20Service.pdf); [custom TTS clause](https://www.nvidia.com/en-us/agreements/enterprise-software/product-specific-terms-for-ai-products/)

### Inferences

- Rank, for this product, as of 1 Dec 2026:

  1. Fish `s2.1-pro-free` — only $0 HTTP API that documents instant cloning and Vietnamese. Failures: promo may already be over, no SLA, fair use, possible training on the sample, commercial terms are soft, Vietnamese quality is vendor-claimed.
  2. Cartesia free Sonic 3.6 — best measured latency and an explicit `vi` clone field. Failures: personal/evaluation licence, ~27 minutes a month, consent of the speaker, no clone-similarity score in the public benchmark.
  3. VieNeu-TTS v3 Turbo on a GPU you control — Apache-2.0, Vietnamese-native, 3–8 s clone. Fails the "no GPU / serverless" constraint and has no independent tone score. v4 is closed.
  4. NVIDIA Magpie Zeroshot hosted — real clone API, Vietnamese in the latest container docs, free key. Fails production terms, third-party custom-TTS ban, logging, gRPC, watermark, and unverified hosted Vietnamese.
  5. Everything else — paid (MiniMax $1.50 per voice, Speechify cloning from $10, Cartesia paid), gated (Google, Azure, OpenAI, NVIDIA self-host), shut down (Hume, PlayHT, Resemble commercial), non-commercial weights (F5 Vietnamese, viXTTS, Spark-TTS), or no Vietnamese cloning (Chatterbox, CosyVoice open weights, Zonos, Kokoro, Deepgram).

- Trigger to stop the free path and pay ElevenLabs (or Cartesia, if a listening test prefers it):

  1. `s2.1-pro-free` returns 402, or the price page drops the $0 row.
  2. A short Vietnamese sentence is heard with a wrong tone. Do this test before any user. No paper found here replaces it.
  3. p95 time to first audio from the Vercel region goes over 1.5 s on a warm function, after using a saved voice id and, for Cartesia, `max_buffer_delay_ms: 0`.
  4. Fair-use throttling, 429s, or the 5-way Fish concurrency cap hits real sessions.
  5. Legal review rejects training on voice samples, or rejects cloning a deceased person without a rights-holder consent record. ElevenLabs is not automatically better on that point; the switch is "a vendor with a paid contract and a consent workflow," not "any paid logo."
  6. The product takes payment. Fish's free commercial grant is not clean enough to be the voice of a paid memorial product.

- Node shape that can meet 1.5 s: clone once when the sample is approved; store the provider voice id in Postgres; on each reply, stream from a reused client. Do not put the reference WAV in the speak request. Do not call ZeroGPU. Do not call NVIDIA for user audio.
- Two clones may be required, one per language. Cartesia says a clone is built from one language. Fish claims one clone covers 83 languages. Believe neither until the same voice id is heard in both English and Vietnamese.
- Reference audio to keep, regardless of vendor: 16-bit mono WAV, 16–48 kHz, 8–15 seconds, one speaker, no music, exact transcript stored beside the file. That file satisfies Fish (10–30 s), Cartesia (10–60 s), VieNeu (3–8 s; trim), and Magpie's container spec (3–10 s). It does not satisfy a live speaker-consent challenge. Record consent separately when the speaker is alive.

### Gaps

- No listening test was run. The rank will change if Fish Vietnamese tones fail and Cartesia's pass, or the reverse.
- ElevenLabs paid IVC price, Vietnamese quality, and latency were out of scope. The owner already knows the free key cannot clone.
- Fish and Cartesia data-processing agreements were not read beyond the pages cited. A lawyer should read them before a deceased person's voice is uploaded.
