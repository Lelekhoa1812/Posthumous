# Vietnamese Real-Time Voice Conversation Technology (as of late 2026)

Scope note: this is a partial fact sheet. Web search hit rate limits for most of the session, so most facts below come from direct fetches of vendor docs and model cards. Items marked UNVERIFIED were not confirmed from a source in this session. No latency or WER figure is given unless a source states it. Treat vendor claims as vendor claims.

## 1. Streaming Vietnamese ASR

### Takeaway
Vietnamese is supported by the major streaming STT APIs (Deepgram Nova-3, Soniox, Gemini Live). Open-source PhoWhisper has the best published Vietnamese WER figures among the sources read, but it is a batch Whisper fine-tune, not a streaming model. Latency numbers for streaming ASR were not found in any source.

### Cited Findings
- Deepgram Nova-3 lists Vietnamese (`vi`) in both its multilingual and monolingual lists. Nova-2 lists `vi` as monolingual only. Flux (Deepgram's turn-aware STT) does NOT support Vietnamese (Flux covers en, es, fr, de, hi, ru, pt, ja, it, nl). The page does not split language support by streaming versus pre-recorded mode; confirm with Deepgram. [Deepgram models and languages overview](https://developers.deepgram.com/docs/models-languages-overview)
- Soniox lists Vietnamese (`vi`) and states that all languages are available in its Real-time API (streaming) as well as the Async API. The page gives no model names, latency figures, or WER numbers and makes only a general "world-leading accuracy" claim. [Soniox supported languages](https://docs.soniox.com/stt/concepts/supported-languages)
- Gemini Live API: the "Languages supported" table, which per Google applies to all Gemini Live API models, includes Vietnamese (Vietnamese (Vietnam), vi-VN). A separate additional-language table applies only to `gemini-3.8-live`. [Gemini Live API configure language and voice](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/live-api/configure-language-voice). The Vertex overview describes the native audio model as supporting multilingual switching and 24 languages. [Gemini Live API overview](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/live-api)
- OpenAI gpt-4o-transcribe: the model page gives no language list and no per-language WER. It states $2.50 per 1M audio input tokens and $10 per 1M output tokens, and is marked DEPRECATED on the page. Vietnamese support could not be confirmed from this page. Check current OpenAI status before building on it. [OpenAI gpt-4o-transcribe model page](https://developers.openai.com/api/docs/models/gpt-4o-transcribe)
- PhoWhisper (VinAI, Le, Nguyen & Nguyen; ICLR 2024 Tiny Papers track; BSD-3-Clause): fine-tuned from multilingual Whisper on an 844-hour Vietnamese dataset covering diverse accents. Five sizes. Table on the GitHub README (metric not labelled in the table; the CMV-Vi column is presumably Common Voice Vietnamese; WER assumed). The table reads:
  - tiny (39M): CMV-Vi 19.05, VIVOS 10.41, VLSP2020 T1 20.74, VLSP2020 T2 49.85
  - base (74M): 16.19, 8.46, 19.70, 43.01
  - small (244M): 11.08, 6.33, 15.93, 32.96
  - medium (769M): 8.27, 4.97, 14.12, 26.85
  - large (1.55B): 8.14, 4.67, 13.75, 26.68
  [PhoWhisper GitHub README](https://github.com/VinAIResearch/PhoWhisper); [model card, huggingface.co/vinai/PhoWhisper-large](https://huggingface.co/vinai/PhoWhisper-large) (no numbers on the card; card points to the paper). The model is batch (chunked) Whisper, not a streaming architecture.
- sherpa-onnx Vietnamese zipformer (streaming, on-device option): page fetch returned 401, so no figures verified. UNVERIFIED.
- Google Chirp 3 Vietnamese support: the Google docs page redirected and the redirect was not followed in this session. UNVERIFIED.
- Azure, Speechmatics, AssemblyAI Vietnamese coverage and streaming latency: not checked in this session. UNVERIFIED.

### Inferences
- For a production Vietnamese voice agent on a managed API, Deepgram Nova-3 and Soniox are the two confirmed streaming options with explicit Vietnamese coverage. Gemini Live covers Vietnamese inside a speech-to-speech stack.
- PhoWhisper-large's published WER (about 4.7 on VIVOS and about 8.1 on the CMV-Vi column) is a credible offline baseline for comparison, but these are the authors' own numbers. Test on your own domain audio.
- Dialect and accent coverage is a real risk for an agent serving all three regions. The PhoWhisper training set covers "diverse accents", but its regional breakdown is not published.

### Gaps
- No streaming first-token or end-of-speech latency figures for any Vietnamese ASR were found.
- No WER figures for Nova-3, Soniox, Chirp 3, or Azure on VIVOS, Common Voice vi, or VLSP were found.
- VLSP paper results and the VIVOS benchmark definition were not read.

## 2. Turn detection in Vietnamese

### Takeaway
LiveKit's official multilingual turn detector does NOT list Vietnamese among its 14 supported languages. Pipecat Smart Turn's README lists Vietnamese (23 languages). Sentence-final particles were not sourced in this session.

### Cited Findings
- LiveKit turn detector docs: the multilingual model supports 14 languages (English, Arabic, German, Spanish, French, Hindi, Indonesian, Italian, Japanese, Korean, Dutch, Portuguese, Turkish, Chinese). Vietnamese is not listed. The Hugging Face model card says the same. [LiveKit turn detector docs](https://docs.livekit.io/agents/logic/turns/turn-detector.md); [livekit/turn-detector on Hugging Face](https://huggingface.co/livekit/turn-detector)
- Third-party alternatives claim Vietnamese: the Namo turn detector plugin (`livekit-plugins-namo-turn-detector`, not an official LiveKit package) lists Vietnamese and a multilingual model covering 23+ languages; a community `livekit-plugins-turn-detection` package also claims Vietnamese. Neither was verified against its model card. [PyPI: livekit-plugins-namo-turn-detector](https://pypi.org/project/livekit-plugins-namo-turn-detector/)
- Pipecat Smart Turn (README, v3.x; BSD-2-Clause): Vietnamese is listed among 23 languages. Model is Whisper-Tiny-based, about 8 MB int8 CPU / about 32 MB fp32 GPU, about 8M parameters. Stated CPU inference: as low as 10 ms on some CPUs, under 100 ms on most cloud instances, about 65 ms on Pipecat Cloud 1x. The README gives no absolute accuracy figure; the only stated comparison is that fp32 is about 1% more accurate than int8. The README labels the version both "v3.2" and `smart-turn-v3`; reconcile before pinning. [pipecat-ai/smart-turn](https://github.com/pipecat-ai/smart-turn)
- Sentence-final particles (nhé, nhỉ, à, ạ, đấy, mà, nha) as turn cues: NO source read in this session addresses them. The Wikipedia "Vietnamese grammar" article does not cover them (it covers tense particles and pronoun politeness only).

### Inferences
- Smart Turn is the only confirmed-Vietnamese open turn model in this session, but its README is the only evidence. Build a Vietnamese evaluation set before relying on it.
- Particles such as nhé, nhỉ, nhá, ạ, nha, and à are plausibly strong end-of-turn markers in Vietnamese speech because they are high-frequency and sentence-final. This is an inference, not a sourced finding; it needs a corpus check.

### Gaps
- No measured Vietnamese turn-detection accuracy or false-positive/false-negative rates for any model.
- No linguistic source on sentence-final particle function was read. Candidate sources: discourse-particle studies in Vietnamese pragmatics (not yet located).

## 3. Streaming Vietnamese TTS with voice cloning

### Takeaway
ElevenLabs Flash v2.5 supports Vietnamese (about 100 ms latency per ElevenLabs). Cartesia Sonic 3.6 supports Vietnamese and voice cloning. Open-source Vietnamese TTS (VieNeu-TTS, viXTTS, F5-TTS-Vietnamese) was not verified in this session. ElevenLabs Multilingual v2 does NOT list Vietnamese.

### Cited Findings
- ElevenLabs language support: Flash v2.5 lists 32 languages, which is the 29 Multilingual v2 languages plus Hungarian, Norwegian and Vietnamese. Latency stated as about 100 ms. Multilingual v2 (29 languages) does not include Vietnamese. Eleven v3 claims 70+ languages but the page does not list them, so Vietnamese support in v3 is UNCONFIRMED. [ElevenLabs TTS capabilities](https://elevenlabs.io/docs/overview/capabilities/text-to-speech)
- ElevenLabs voice cloning: the page describes cloning for Eleven v4 Turbo / v4 but does not tie cloning to Flash v2.5. Model-level cloning support for Flash v2.5 is UNCONFIRMED.
- Cartesia Sonic 3.6: "speaks 44 languages"; Vietnamese (`vi`) is in its table. Voice cloning is supported; the page points to a guide, and PVCs made on older models work on Sonic 3.6. Time-to-first-audio is not stated on the page read. [Cartesia TTS models](https://docs.cartesia.ai/build-with-cartesia/models/tts)
- VieNeu-TTS (Hugging Face, DrDrunk/VieNeu-TTS): fetch returned 401. Licence, cloning, and streaming status UNVERIFIED.
- F5-TTS-Vietnamese, viXTTS, MiniMax, Fish Audio, Google Cloud TTS Vietnamese voices: not checked in this session. UNVERIFIED.

### Inferences
- For a Vietnamese voice agent, the managed options with confirmed Vietnamese are ElevenLabs Flash v2.5 (no confirmed cloning on that model) and Cartesia Sonic 3.6 (confirmed cloning). Check the cloning terms for the specific model before committing.
- Tone accuracy cannot be judged from these vendor pages. Tone errors are the main Vietnamese TTS quality risk, and an A/B listening test with native speakers is needed.

### Gaps
- No measured Vietnamese tone-accuracy scores (MOS, tone-error rate) for any TTS.
- No time-to-first-audio figure for Cartesia Sonic 3.6 or ElevenLabs v3.
- Open Vietnamese TTS models were not checked; treat them as an open item.

## 4. Speech-to-speech models with Vietnamese

### Takeaway
Gemini Live API lists Vietnamese (vi-VN) for all its models. The OpenAI Realtime API was not checked for Vietnamese. No quality report on Vietnamese speech-to-speech was found in this session.

### Cited Findings
- Gemini Live API: vi-VN is in the language table that applies to all Gemini Live models (see section 1). [Gemini Live API configure language and voice](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/live-api/configure-language-voice)
- OpenAI Realtime API (`v1/realtime`) is listed as supported on the gpt-4o-transcribe page, but Vietnamese support in the realtime voice model was NOT checked. UNVERIFIED.

### Inferences
- Speech-to-speech (Gemini Live) is a viable Vietnamese option on language-list grounds, but it gives less control over ASR, turn detection, and TTS tone than a cascaded stack.

### Gaps
- No quality, accent, or tone reports for Vietnamese speech-to-speech output.
- OpenAI Realtime Vietnamese coverage and latency not checked.

## 5. Vietnamese conversational norms

### Takeaway
Kinship terms serve as first and second person pronouns and carry age and status meaning. Tôi is the only neutral first person in polite speech. The politeness particles (ạ, dạ, vâng) and backchannels (ừ, ờ, dạ, vâng) were NOT sourced in this session; the sources read do not cover them.

### Cited Findings
- Kinship-based address (Wikipedia "Vietnamese pronouns"; citing Thompson 1965/1987 and Duffield 2019, not independently verified): anh/chị and em are reciprocal older/younger sibling terms, used outside the family for slightly older or younger people. con/cháu are child/grandchild terms, used for much younger people; cháu is more common in the North and con in the South. ông/bà are grandfather/grandmother, used for old men and women and formally for middle-aged adults. A young speaker addressing an elderly stranger typically uses ông/bà for the listener and cháu/con for themselves. Strangers are addressed by apparent age using anh, chị, cô, ông, bà, with tôi as the reciprocal first person. [Wikipedia: Vietnamese pronouns](https://en.wikipedia.org/wiki/Vietnamese_pronouns)
- Informal and impolite forms: tao, mày, mi, bay are familiar or superior-to-inferior forms, generally impolite outside families or superiors. mình is intimate (e.g., between spouses). tớ is informal among peers. bạn is popular among young people, typically in early twenties. nó is used for animals, children, and scorned adults. (same source)
- Tôi is "the only pronoun that can be used in polite speech"; other superior-to-inferior forms are otherwise considered impolite; kinship terms have grammaticalised to a large extent and function as honorifics or pejoratives. [Wikipedia: Vietnamese grammar](https://en.wikipedia.org/wiki/Vietnamese_grammar)
- Pronoun avoidance: speakers often use kinship terms instead of direct pronouns to be polite; using a name for oneself or for the listener is more personal and informal than pronouns. (same source)
- Dialects: the Vietnamese language article says Vietnamese has traditionally been divided into Northern, Central and Southern dialect groups, and that the language inside Vietnam has gradually shifted toward the Northern dialect since 1975. It says the six-tone system described is the northern one (Hanoi), other dialects may have about five tones, and the tone contrast is mainly quality in the North (Hanoi) and mainly pitch in the South (Ho Chi Minh City). Cited: Nguyễn & Edmondson (1998); Hwa-Froelich & Hodson (2002); Haudricourt (2017). The article notes that a North-Central category is not in its text. [Wikipedia: Vietnamese language](https://en.wikipedia.org/wiki/Vietnamese_language)
- Sentence-final particles (nhé, nhỉ, à, ạ, đấy, mà, nha), politeness particles (ạ, dạ, vâng), and backchannels (ừ, ờ, dạ, vâng): the Wikipedia "Vietnamese grammar" article does not discuss them; it names only tense particles (đã, sẽ, đang, sắp, rồi as a post-verb exception). NOT SOURCED.

### Inferences
- An agent should choose address terms from the user's apparent age and the relationship it is simulating, and should avoid tao/mày/bạn unless the persona calls for it. Default polite first person is tôi, with kinship terms commonly preferred over pronouns.
- Regional tone and pronunciation differences affect both ASR and TTS. Test the agent with Northern and Southern speakers; do not assume one dialect covers all users. The North is more likely to use cháu and the South con, per the kinship source.
- Backchannel and particle behaviour (dạ, vâng, ừ, ờ) is required for natural turn-taking but cannot be specified from the sources read here. This needs a corpus study or a native-speaker review.

### Gaps
- No linguistic source was read on ạ, dạ, vâng, ừ, ờ, or sentence-final particles as backchannels or turn cues. Candidate sources: Thompson (1965/1987) grammar; discourse-particle work by Vietnamese linguists. Not yet located or verified.
- The Northern/Central/Southern tone comparison table on the Wikipedia language page was truncated and not read.
- No regional pronoun-use data beyond the cháu/con North/South note.

## Source list (direct fetches and search snippets used)
- https://developers.deepgram.com/docs/models-languages-overview
- https://docs.soniox.com/stt/concepts/supported-languages
- https://docs.cloud.google.com/vertex-ai/generative-ai/docs/live-api/configure-language-voice
- https://docs.cloud.google.com/vertex-ai/generative-ai/docs/live-api
- https://developers.openai.com/api/docs/models/gpt-4o-transcribe
- https://github.com/VinAIResearch/PhoWhisper
- https://huggingface.co/vinai/PhoWhisper-large
- https://docs.livekit.io/agents/logic/turns/turn-detector.md
- https://huggingface.co/livekit/turn-detector
- https://pypi.org/project/livekit-plugins-namo-turn-detector/
- https://github.com/pipecat-ai/smart-turn
- https://elevenlabs.io/docs/overview/capabilities/text-to-speech
- https://docs.cartesia.ai/build-with-cartesia/models/tts
- https://en.wikipedia.org/wiki/Vietnamese_pronouns
- https://en.wikipedia.org/wiki/Vietnamese_grammar
- https://en.wikipedia.org/wiki/Vietnamese_language

Not reachable in this session (HTTP 401 or 404 or redirect not followed): huggingface.co/DrDrunk/VieNeu-TTS; huggingface.co/k2-fsa/sherpa-onnx-zipformer-vi-2025-04-20; docs.pipecat.ai smart-turn overview; arXiv 2406.02537 (wrong paper, TopViewRS, not PhoWhisper); Google Speech-to-Text supported languages (redirect not followed).
