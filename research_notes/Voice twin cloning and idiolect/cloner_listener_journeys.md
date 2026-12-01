# Voice twin cloning and idiolect: cloner and listener journeys

*Research current as of 1 December 2026. Items from 2022–2024 are labelled where age matters for product UX.*

## Vendor voice enrolment: prompts, consent, feedback, and time-to-preview

### Takeaway
Leading cloner flows cluster into **instant/zero-shot** (≈10 s–5 min upload, seconds-to-minutes preview, lighter verification) versus **professional** (≈10 min–3 h audio, live phrase reading + speaker match, 10 min–6 h training). Memorial products should mirror the **professional consent pattern** (spoken statement + voice match) even when the underlying model is instant, and should ship **Apple/Relate-grade guided recording** (noise check, retakes, resumable progress) for living subjects and archival upload for deceased.

### Cited Findings

**ElevenLabs (IVC vs PVC)** — [IVC sample guidance](https://elevenlabs.io/docs/help-center/product/voices/voice-cloning/how-many-voice-samples-should-i-upload-for-instant-voice-cloning); [Voice Lab overview / PVC captcha](https://elevenlabs.io/elevenlabs-voices-a-comprehensive-guide); [marketing page](https://join.elevenlabs.io/voice-cloning)

- **IVC data window:** No fixed prompt count; **total runtime** matters. Docs say **>2–3 minutes often adds little**; marketing says **1–5 minutes**; cases cited from **30 s to 10 min** with variable quality.
- **IVC consent:** Mandatory **rights confirmation** before each upload; **no PVC-style captcha** on IVC per third-party KB — [Scenario KB](https://help.scenario.com/articles/7309590169-train-a-voice-clone-ivc) (2025).
- **IVC speed:** Marketing claims clone in **seconds**; 2024 press described **~20 minutes** wall-clock for instant clone — [Tom's Guide, Apr 2024](https://www.tomsguide.com/ai/i-cloned-my-voice-with-elevenlabs-ai-and-the-results-are-so-accurate-its-scary).
- **PVC data:** **≥30 minutes** minimum, **~3 hours optimal**; training **2–4 hours** (marketing) to **up to 6 hours** (2024 review).
- **PVC verification:** Speaker reads **text captcha within 10 seconds**; **voice profile match** against uploads; **4 attempts** then manual review — [comprehensive guide](https://elevenlabs.io/elevenlabs-voices-a-comprehensive-guide).
- **Live feedback:** Product docs emphasise **audio quality > sample count**; no published level-meter specs in public docs (gap).

**Fish Audio (Instant vs PVC)** — [best practices](https://docs.fish.audio/developer-guide/best-practices/voice-cloning); [PVC flow](https://docs.fish.audio/overview/platform/create-voice/professional-voice-clone); [blog Jun 2026](https://fish.audio/blog/professional-voice-cloning/)

- **Instant:** **≥10 s**; **2–3 clips × 15–20 s** recommended; preview in **~1 minute**; optional **`enhance_audio_quality`** denoise — [API docs](https://docs.fish.audio/features/voice-cloning).
- **PVC:** **≥10 min** total (up to **180 min**); **12–15 clips × 45–60 s**, each **<1 min**; per-file reject reasons (**multi-speaker**, no speech, noise).
- **PVC verify:** On-screen passage, **≤30 s** live read; mismatch reasons surfaced; **proxy PDF** path for non-present owner.
- **PVC training:** **10–30 min** after verify; full flow **1–2 hours**.

**Resemble AI** — [clone overview](https://docs.resemble.ai/voice-creation/voices/clone-overview); [VentureBeat Apr 2024](https://venturebeat.com/business/resemble-ai-launches-tool-to-make-ai-voice-clones-in-a-minute)

- **Rapid:** **10 s–3 min** (often **~10 s effective** in downstream APIs — [Telnyx params](https://developers.telnyx.com/docs/voice/voice-design-lab/clone-voice/parameters)); training **<1 minute**.
- **Legacy professional path (2024):** **~25 sentences / ≥3 minutes**; **~1 hour** training (being displaced by Rapid).
- **API path:** **≥3 recordings totalling ~10 s** with transcripts optional on rapid path.

**Descript Overdub** — [TTS editing FAQ Jul 2026](https://www.descript.com/blog/article/text-to-speech-edit-audio); [quality tips Jul 2026](https://www.descript.com/blog/article/ai-voice-generator-tips)

- **Minimum 10 minutes** of vendor script; **30–90 minutes** recommended for production.
- **Consent:** User must read script including **identity affirmation**; **cannot** train on third-party voice without that statement.
- **Processing:** **2–24 hours** reported in third-party tutorials (2026).
- **2026 UX shift:** Upload existing recordings possible, not only live script read — [Primal Video Jan 2026](https://primalvideo.com/guides/edit-videos-by-editing-text-descript-tutorial/).

**Speechify API cloning** — [overview](https://docs.speechify.ai/build/guides/voice-cloning/overview); [create voice API](https://docs.speechify.ai/build/api-reference/v1/voices/post)

- **Sample:** **10–30 s** (hard cap **<60 s**, **<5 MB**).
- **Consent:** **Two-leg flow** — issue **challenge phrase**, record speaker reading it (**5–30 s**); STT check phrase + **same speaker as sample**; challenge **single-use** and expiry.
- **Jurisdiction:** Cloning blocked from some IPs — [overview](https://docs.speechify.ai/build/guides/voice-cloning/overview).

**Microsoft Azure Personal Voice** — [overview](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/personal-voice-overview); [consent](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/personal-voice-create-consent); [responsible AI data/privacy](https://learn.microsoft.com/en-us/azure/foundry/responsible-ai/speech-service/text-to-speech/data-privacy-security); [transparency note](https://learn.microsoft.com/en-us/azure/foundry/responsible-ai/speech-service/text-to-speech/transparency-note)

- **Prompt audio:** **5–90 seconds** after separate **verbal consent recording** (locale-specific script, e.g. en-US: *"I [name] am aware that recordings of my voice will be used by [company] to create and use a synthetic version of my voice."*).
- **Training time:** Docs **<5 seconds** model creation post-consent; portal upload/record consent.
- **Verification:** **Speaker verification** between consent file and prompt — [data/privacy note](https://learn.microsoft.com/en-us/azure/foundry/responsible-ai/speech-service/text-to-speech/data-privacy-security).
- **Memorial relevance:** **Limited Access** — personal voice **not** for open-ended user-generated chat; output must stay **in-app, non-publishable** unless approved use case — [transparency note](https://learn.microsoft.com/en-us/azure/foundry/responsible-ai/speech-service/text-to-speech/transparency-note). **Watermarks** on personal voice output.
- **Disclosure obligation:** Customers must **disclose synthetic nature** and provide **feedback channel** — [limited access](https://learn.microsoft.com/en-us/azure/foundry/responsible-ai/speech-service/text-to-speech/limited-access).

**Apple Personal Voice (accessibility enrolment, not cloud clone)** — [Apple Support](https://support.apple.com/en-us/104993); [Apple ML research Dec 2023](https://machinelearning.apple.com/research/personal-voice); [Engadget Dec 2023 review](https://www.engadget.com/how-to-use-personal-voice-on-iphone-with-ios-17-193002021.html)

- **Prompt count:** **150 sentences**; Apple marketed **~15 minutes** audio (2023); reviewers report **~30 minutes** session time.
- **UX patterns:** **Ambient noise check** before recording; **Continuous vs stop-at-phrase** modes; **pause/resume**; on-device training **overnight** while charging+locked; progress notification.
- **Phonetic coverage:** Diverse phrase set (questions, commands, emotional lines) — [Engadget](https://www.engadget.com/how-to-use-personal-voice-on-iphone-with-ios-17-193002021.html).
- **Evaluation corpus (research):** 44 speakers × **10 min** iPhone recordings — [Apple ML](https://machinelearning.apple.com/research/personal-voice).

**Google Project Relate (ASR enrolment, not TTS clone)** — [startup guide PDF](https://sites.research.google/relate/files/Project_Relate_Guide.pdf); [help centre](https://sites.research.google/relate/help/)

- **500 phrase cards** (100 per level); **exact wording** required; **playback + re-record** on early cards; **skip** allowed; **custom cards** (3–5 variants for proper nouns).
- **Hardware:** Phone **6–18 inches** from mouth; block mic warning.
- **Time-to-model:** After upload, **up to 24 hours**; **Low/Medium/High** recognition score.
- **Status Dec 2026:** **No new sign-ups** — [help centre](https://sites.research.google/relate/help/).

**Pattern table (vendor enrolment)**

| Provider | Prompts / structure | Min clean audio | Consent / verify | Time to first preview | Live feedback |
| --- | --- | --- | --- | --- | --- |
| ElevenLabs IVC | Upload-led | ~30 s–5 min (sweet spot 1–3 min) | Checkbox rights | Seconds–~20 min | Quality guidance only |
| ElevenLabs PVC | Upload + 10 s captcha read | ≥30 min (3 h optimal) | Captcha voice match, 4 tries | 2–6 h | Manual review fallback |
| Fish Instant | 2–3 short paragraphs | ≥10 s | Permission warning | ~1 min | `enhance_audio_quality` |
| Fish PVC | 12–15 clips scripted | ≥10 min | Live read ≤30 s | 10–30 min train | Per-clip reject reasons |
| Resemble Rapid | Upload | 10 s–3 min | Biz plan; less formal than Speechify | <1 min | — |
| Descript | Vendor script | 10 min (30–90 prod) | In-script affirmation | 2–24 h | Studio tips |
| Speechify | Challenge phrase | 10–30 s + consent read | Challenge STT + speaker match | API sync | IP jurisdiction gate |
| Microsoft PV | Consent + 5–90 s prompt | Same session | Consent script + SV | <5 s (API) | Portal record/upload |
| Apple PV | 150 sentences | ~15 min target | On-device; no third-party | Hours overnight | Noise meter, retake UI |
| Relate | 500 cards | 500 utterances | Research ToS | Days | Playback on card |

### Inferences

- **Posthumous cloner (living subject)** should target **Apple-grade UX** (resumable 150-line equivalent for EN+VI idiolect), **Fish PVC-grade QC** (per-clip rejection), and **Speechify/Microsoft-grade consent** (spoken statement + automated match).
- **Deceased archival path** cannot use live captcha; must rely on **estate-holder attestation + provenance upload**, with **stronger disclosure** on listener side (see below).
- **Instant backends** are fine for **draft preview**; **production memorial voice** should require **≥2–3 minutes clean single-speaker** enrolment or curated archival segments meeting the same bar.

### Gaps

- Public docs rarely specify **peak meters, clipping detectors, or SNR thresholds** (except Relate/Apple qualitative checks).
- **ElevenLabs IVC** rights checkbox vs **PVC biometric verify** — memorial dead-voice may need internal verify akin to PVC without live deceased.

---

## Archival audio of a deceased person: upload, diarisation, consent

### Takeaway
Vendors converge on **single-speaker, minimal noise, consistent channel**; memorial archival work needs **explicit diarisation + target-speaker selection**, **≥2–3 minutes clean** (or **≥10 minutes** for PVC-grade), and **policy for co-speakers** in family recordings.

### Cited Findings

- **Minimums across cloners:** Fish **10 s** instant / **10 min** PVC — [PVC docs](https://docs.fish.audio/overview/platform/create-voice/professional-voice-clone); ElevenLabs **>2–3 min** meaningful for IVC — [docs](https://elevenlabs.io/docs/help-center/product/voices/voice-cloning/how-many-voice-samples-should-i-upload-for-instant-voice-cloning); Descript **10–90 min** — [blog](https://www.descript.com/blog/article/ai-voice-generator-tips).
- **Multi-speaker rejection:** Fish flags **multiple speakers** per clip — [PVC](https://docs.fish.audio/overview/platform/create-voice/professional-voice-clone); ElevenLabs requires **single speaker** — [guide](https://join.elevenlabs.io/voice-cloning).
- **Enhancement:** Fish **`enhance_audio_quality`** for noisy phone/voicemail — [API](https://docs.fish.audio/features/voice-cloning); trade-off: avoid on already-clean studio audio.
- **Amazon Alexa deceased-voice demo (2022):** Claimed **<1 minute** sample for likeness — [NPR Jun 2022](https://www.npr.org/2022/06/23/1107079194/amazon-alexa-dead-relatives-voice); illustrates **technical feasibility vs consent backlash**.
- **Ethics — third-party creation:** Hollanek & Nowaczyk-Basińska (*Philosophy & Technology*, 2024) — postmortem privacy violated when deadbots built **without donor consent**; still argue total ban impractical — [Springer](https://link.springer.com/article/10.1007/s13347-024-00744-w).
- **Security evaluation:** Ali & Weiss (2026) Eternos claims **two voice recordings** at signup as safeguard; researchers **bypassed with TTS** — [PDF](https://opus.fhv.at/frontdoor/deliver/index/docId/7339/file/uDay2026_Ali_Weiss.pdf).

### Inferences

- Pipeline: **ingest → VAD → diarise → rank segments by target speaker purity → manual owner approve → merge ≥N seconds**.
- **Suggested operational minimums for Posthumous memorial clone:** **≥180 s** clean target-speaker after diarisation for **preview tier**; **≥600 s** for **approved production tier** (aligned with ElevenLabs/Fish PVC floors, adjusted down for memorial feasibility).
- **Co-speaker consent:** If archival clip contains identifiable third parties, **block segment** until owner confirms **right to use** or segment is redacted (no published vendor template — memorial-specific policy).

### Gaps

- No grief-tech vendor publishes **diarisation accuracy SLAs** on voicemail/video ingest.
- **Vietnamese** ECAPA thresholds differ from English — see quality section.

---

## Listener journey: grief-tech, disclosure, onboarding, voice vs retrieval

### Takeaway
Market splits into **(A) retrieval playback** (HereAfter, StoryFile: no generative voice; match + play canned audio/video) versus **(B) generative griefbots** (Eternos, Replika, Project December: open-ended text + synthetic voice). Posthumous is **(B) with grounding** — should combine **StoryFile-style “no fabrication” cues** with **explicit AI-voice labelling** and **citation UI**.

### Cited Findings

**HereAfter AI (listener)** — [Play Store](https://play.google.com/store/apps/details?hl=en_US&id=com.hereafter.app); [Ali & Weiss 2026 evaluation](https://opus.fhv.at/frontdoor/deliver/index/docId/7339/file/uDay2026_Ali_Weiss.pdf); [MIT Technology Review Oct 2022](https://www.technologyreview.com/2022/10/18/1061320/digital-clones-of-dead-people/)

- Creator records **guided prompts**; invite-only access.
- **20 recordings** unlock avatar; listener **`Converse`** tab is **voice-only** (no text UI in 2025–26 audit).
- Interaction = **retrieve closest stored story**, not generative TTS of new sentences — [uDay2026](https://opus.fhv.at/frontdoor/deliver/index/docId/7339/file/uDay2026_Ali_Weiss.pdf).
- **Onboarding:** Email invite → account required; per-recording **2-minute cap** in tested flow.
- **Disclosure gap:** uDay2026 notes limited **identity verification** for who is being memorialised.

**StoryFile Life (listener)** — [FAQ](https://life.storyfile.com/support); [BBC Aug 2022](https://www.bbc.com/news/technology-62552696); [National Aug 2023](https://www.thenationalnews.com/weekend/2023/08/25/raising-the-dead-how-ai-is-allowing-people-to-hear-from-lost-loved-ones-again/)

- **Curated StoryLines** answered on video while alive; **NLP match** plays **pre-recorded** answer — **AI does not invent words** — [FAQ](https://life.storyfile.com/support).
- Listener speaks questions **as to a person**; paraphrase-tolerant retrieval.
- Example scale: **~120 questions / ~4 hours filming** (Marina Smith case) — [National](https://www.thenationalnews.com/weekend/2023/08/25/raising-the-dead-how-ai-is-allowing-people-to-hear-from-lost-loved-ones-again/).

**Eternos (generative listener)** — [Ali & Weiss 2026](https://opus.fhv.at/frontdoor/deliver/index/docId/7339/file/uDay2026_Ali_Weiss.pdf); [TechCrunch Nov 2025 pivot](https://techcrunch.com/2025/11/11/immortality-startup-eternos-pivots-to-a-personal-ai-that-sounds-like-you)

- **Multimodal ingest** (text, AV, docs); **Premium Voice Replica** on paid tiers; **5 MB/month** interaction bandwidth on consumer tier (2025 test).
- Presents as **digital twin** speaking as the person — generative, not clip retrieval.

**Amazon Alexa deceased-voice (listener backlash, 2022)** — [Ars Technica](https://arstechnica.com/gadgets/2022/06/amazon-uses-kids-dead-grandma-in-morbid-demo-of-alexa-audio-deepfake/); [Fortune](https://fortune.com/2022/06/23/amazons-plan-for-alexa-to-mimic-anyones-voice-raises-fears-it-will-be-used-for-deepfakes-and-scams/)

- Demo: child hears **grandmother read Wizard of Oz** from short sample; public framing as **comfort** drew **“creepy/morbid”** reactions and **deepfake scam** fears.
- Microsoft contrast: restricted voice mimicry due to **misuse risk** — [Fortune](https://fortune.com/2022/06/23/amazons-plan-for-alexa-to-mimic-anyones-voice-raises-fears-it-will-be-used-for-deepfakes-and-scams/) citing Reuters/**Natasha Crampton**.

**CHI griefbot usage (listener psychology)** — [Xygkou et al., CHI 2023](https://dl.acm.org/doi/10.1145/3544548.3581154)

- **n=10** mourners using **Replika** / **Project December** simulations.
- Roles: **listener, deceased simulation, friend, romantic partner, emotion coach**.
- **Benefits cited:** loneliness “first aid”, processing “unfinished business”, **awareness bot ≠ deceased** but still valued resemblance.
- **Risks cited:** superficial replies frustrate; **late-night solo use**; society’s **grief timeline pressure** drives bot use.

### Inferences

- **Good listener onboarding:** (1) **who** memorialises whom + **AI/synthetic** label before first audio; (2) **invite-only** with mutual consent where possible — [deadbots mutual consent](https://link.springer.com/article/10.1007/s13347-024-00744-w); (3) default **text-first** with **opt-in voice**; (4) **citations/evidence** for every autobiographical claim (Posthumous invariant).
- **Bilingual EN/VI:** Microsoft personal voice supports **~100 locales** with auto language detection — [overview](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/personal-voice-overview); cloning quality still needs **per-locale enrolment** samples.

### Gaps

- Limited public UX detail for **You Only Virtual, 2wai, Seance AI, Character.ai voice** in memorial context (general companion voice, not death-specific).
- **Project December / Replika** listener UX changes frequently; CHI 2023 remains best stable citation.

---

## Harms, failure modes, and research-backed safeguards

### Takeaway
Research clusters harms into **misattribution/anthropomorphism**, **unwanted contact and non-consenting deadbots**, **dependency/complicated grief**, **children**, **second death/service loss**, and **reputational/hallucination** damage. Posthumous mitigations should map **1:1** to measurable listener/cloner controls.

### Cited Findings

**Generative Ghosts (CHI 2025)** — [ACM](https://dl.acm.org/doi/10.1145/3706598.3713758); [arXiv Jan 2024](https://arxiv.org/html/2402.01662v1)

- Risk categories: **mental health, reputational, security, socio-cultural**.
- Mental health: **delayed accommodation**, **complicated grief / over-reliance**, **anthropomorphism**, **deification**, **second deaths** when service ends.
- Reputational: **privacy, hallucination, fidelity** harms to deceased memory.
- Design levers: **first- vs third-party** provenance, **static vs evolving** ghost, embodiment.

**Deadbots paper (2024)** — [Springer](https://link.springer.com/article/10.1007/s13347-024-00744-w); [Cambridge news](https://www.cam.ac.uk/research/news/call-for-safeguards-to-prevent-unwanted-hauntings-by-ai-chatbots-of-dead-loved-ones)

- Recommendations: **donor consent before death**; **retire/deactivate** procedures; **meaningful transparency**; **adults-only** (Replika **18+** cited); **mutual consent** of donor **and** interactants; avoid **surprise notifications** (“Stay” scenario: prepaid 20-year bot pings unwilling child).

**Thanatechnology scoping review (CHI 2023)** — [Albers et al.](https://dl.acm.org/doi/10.1145/3544548.3581199)

- **107 HCI papers**; focus on **bereaved over dying**; digital remains/remembrance/coping.

**HCI grief study (CHI 2023)** — [Xygkou et al.](https://dl.acm.org/doi/10.1145/3544548.3581154)

- Users distinguish bot from deceased **cognitively** but still seek **authentic-enough** simulation; frustration when **breaks immersion**.

**Alexa 2022 harm themes** — [HT Tech](https://tech.hindustantimes.com/tech/news/creepy-morbid-monstrosity-amazon-alexa-creeps-out-internet-with-voices-of-the-dead-71656065304512.html)

- **Deepfake fraud**, **epistemic mistrust**, **psychological harm to children** in demo framing.

**Commercial griefbot security (2026)** — [Ali & Weiss](https://opus.fhv.at/frontdoor/deliver/index/docId/7339/file/uDay2026_Ali_Weiss.pdf)

- Weak **identity verification**; **spoofed voice consent** on Eternos; **ToS termination** risk = practical **second death**.

### Inferences — failure mode → guardrail

| Failure mode | Example | Guardrail |
| --- | --- | --- |
| Surprise playback | Auto-play voice in shared space | Default **muted / text-first**; voice requires **tap + hold** |
| Misattribution | User thinks AI **is** deceased | **Persistent AI label** + periodic reminder; no “presence” copy |
| Unwanted haunting | Invites/notifications without interactant consent | **Interactant opt-in** before access; **no bot-initiated push** |
| Child harm | Grandchild hears cloned dead parent | **18+ gate** or guardian-mediated mode — [deadbots](https://link.springer.com/article/10.1007/s13347-024-00744-w) |
| Dependency | Nightly hours with bot — [CHI 2023 P02](https://dl.acm.org/doi/10.1145/3544548.3581154) | **Session nudges**, **quiet hours**, usage transparency |
| Wrong biography | Hallucinated life story | **Refuse to answer** without evidence (Eternos HLM pattern in [uDay2026](https://opus.fhv.at/frontdoor/deliver/index/docId/7339/file/uDay2026_Ali_Weiss.pdf)) + citations |
| Second death | Subscription ends | **Export/delete**; **revoke voice**; estate controls |

### Gaps

- Sparse **quantitative** data on griefbot **clinical outcomes** (Lindemann 2022 medical-device framing debated in deadbots paper).

---

## Listener controls and interaction patterns

### Takeaway
Memorial voice UI should default **text**, use **push-to-talk** (not unbounded VAD) for grief contexts, support **barge-in stop**, **speed 0.75–1.25×**, **replay**, **citation drill-down**, **report wrong answer**, **quiet hours**, and **EN/VI** locale sync on captions.

### Cited Findings

- **HereAfter:** Voice-only converse — shows risk of **no caption fallback** — [uDay2026](https://opus.fhv.at/frontdoor/deliver/index/docId/7339/file/uDay2026_Ali_Weiss.pdf).
- **StoryFile:** Spoken questions, tolerant retrieval — [support](https://life.storyfile.com/support).
- **Apple Personal Voice output:** User types → **Live Speech** TTS (accessibility pattern for **user-initiated** playback) — [Apple Support](https://support.apple.com/en-us/104993).
- **Microsoft:** **Disclose synthetic** + user reporting — [limited access conduct](https://learn.microsoft.com/en-us/azure/foundry/responsible-ai/speech-service/text-to-speech/limited-access).

### Inferences — control checklist

| Control | Recommended default | Measure |
| --- | --- | --- |
| Input mode | **Push-to-talk**; optional typed question | ≥95% sessions start text-only if user preference unset |
| Captions | **On** during any TTS; transcript persists | 100% playback sessions show synced text |
| AI label | Before first audio + in player chrome | Visual + screen-reader text on every play |
| Stop / barge-in | **Stop** ends TTS <300 ms | P95 stop latency |
| Speed | 0.75×, 1×, 1.25× | User setting persisted |
| Citations | “Why did it say this?” opens evidence list | 100% factual claims linked |
| Wrong answer | Report → owner queue | Time-to-ack ≤7 days (product policy) |
| Quiet hours | Viewer TZ, no audio push | Configurable |
| Voice opt-in | Account flag `voice_enabled=false` default for new viewers | Enrolment funnel metric |

### Gaps

- No grief-tech benchmark for **barge-in latency**; borrow voice-assistant **<300 ms** target as engineering budget.

---

## Accessibility (WCAG 2.2 AA) for recording and playback

### Takeaway
AA for memorial voice requires **captions for prerecorded TTS** (1.2.2), **keyboard-operable** record/stop/play, **screen-reader announcements** for recording state and level warnings, and **reduced-motion** alternative to animated waveforms (2.3.3 / 2.2.x animation from prefers-reduced-motion).

### Cited Findings

- **WCAG 2.2** — prerecorded synchronized media needs **captions** (Level A 1.2.2); **audio description** when visual-only info (1.2.3); **live captions** AA 1.2.4 — [WCAG 2.2](https://www.w3.org/TR/WCAG22/); [Understanding 1.2.2](https://www.w3.org/WAI/WCAG22/Understanding/captions-prerecorded.html).
- **Audio-only podcasts:** provide **transcript** (A 1.2.1) — [WAI planning guide](https://www.w3.org/WAI/media/av/planning/).
- **Apple enrolment:** Accessibility path for **motor/speech** users — pause/resume, modes — [Engadget](https://www.engadget.com/how-to-use-personal-voice-on-iphone-with-ios-17-193002021.html).

### Inferences

| UI element | AA requirement |
| --- | --- |
| Record button | Keyboard activatable; `aria-pressed` / live region “Recording, 0:42” |
| Level meter | Text alternative: “Too quiet / Good / Clipping” |
| Waveform | Static bar or hidden when `prefers-reduced-motion: reduce` |
| Playback | Focusable stop; captions editable contrast ≥4.5:1 |
| Errors | Programmatic association with field (3.3.1) |

### Gaps

- WCAG does not define **microphone permission** copy; map to **informed consent** separately.

---

## Measurable quality bar and Posthumous acceptance rubric

### Takeaway
Vendor/public research rarely publish **single global MOS/UTMOS gates** for cloning; use **calibrated speaker verification**, **round-trip ASR WER**, subjective MOS **≥4.0/5** on in-house memorial prompts, and **latency P95 ≤2.5 s** to first audio byte for listener UX. **Enrolment completion** and **retake rates** are leading indicators.

### Cited Findings

**Speaker similarity (ECAPA)** — [HuggingFace discussion](https://huggingface.co/speechbrain/spkrec-ecapa-voxceleb/discussions/7) *(note: model slug speechbrain/spkrec-ecapa-voxceleb)*; [Vietnamese fine-tune README](https://huggingface.co/pkl15/final-ecapa-vietnamceleb-speaker-verification/blob/main/README.md); [SIG-VC paper threshold ~0.6](https://export.arxiv.org/pdf/2111.03811v3.pdf); [VoxFusion EER calibration 0.2951](https://github.com/sushii-12/voxfusion); [voice-cloning attack 0.80–0.86 accepted on ECAPA](https://doi.org/10.1109/aiei69164.2026.11496823)

- **No universal cosine threshold**; must calibrate on **in-domain** EN/VI memorial audio.
- Vietnamese fine-tuned model: DEV-calibrated threshold **0.1566**, TEST EER **8.42%** — [README](https://huggingface.co/pkl15/final-ecapa-vietnamceleb-speaker-verification/blob/main/README.md).
- **Security note:** Cloned speech can **pass** verification — similarity is **necessary not sufficient** for consent.

**Enrolment time benchmarks (cloner)**

| Stage | Target (Posthumous proposal) | Basis |
| --- | --- | --- |
| Living guided record | ≤25 min active time for core pack | Apple 150 prompts ~15–30 min |
| First draft preview | ≤90 s after upload | Fish/Resemble instant |
| Production approve | ≤24 h async QC | Fish PVC train window |
| Consent capture | 1 spoken statement + match | Microsoft/Speechify/Fish |

**Intelligibility / round-trip**

- Industry practice (not vendor-published for grief): measure **CER/WER** on **50 held-out memorial sentences** after TTS→ASR round trip; gaps documented — no public ElevenLabs memorial WER.

**Subjective voice quality**

- Descript reviewers: **10 min training** → uncanny; **30–90 min** recommended — [tips](https://www.descript.com/blog/article/ai-voice-generator-tips).
- Use **MOS** or **UTMOS** on **n≥15** listeners per locale for **production approval** (internal benchmark; no vendor MOS SLA found).

**Listener latency**

- No grief-tech P95 published; **Alexa/Microsoft** sub-second TTS common for short utterances — engineering budget **≤2.5 s P95** first audible byte for mobile memorial answers (including retrieval).

### Acceptance rubric — Cloner side (A)

| ID | Criterion | Measurement | Pass threshold |
| --- | --- | --- | --- |
| C1 | Rights & consent | Spoken terms + owner attestation on file | 100% approved voices |
| C2 | Clean audio duration | Single-speaker seconds after QC | ≥180 s preview; ≥600 s production |
| C3 | Speaker consistency | ECAPA cosine vs enrolment centroid (calibrated) | ≥ calibrated genuine threshold; manual if within 5% band |
| C4 | Clip reject rate | % clips auto-rejected on upload | ≤30% on guided living record; ≤50% on archival with enhancement |
| C5 | Enrolment completion | Owners reaching “preview played” | ≥70% of started enrolments |
| C6 | Retakes per prompt | Median retakes | ≤2 for living; ≤1 for archival auto-segment |
| C7 | Idiolect coverage | Custom phrases/nicknames recorded | ≥20 owner-approved entries for production |
| C8 | Revocation | Delete voice model + caches | ≤24 h complete purge |
| C9 | Preview MOS | 5-point scale, n≥5 internal + n≥10 family beta | Mean ≥3.8 preview, ≥4.0 production |
| C10 | Round-trip WER/CER | 50 sentence held-out per locale | WER ≤12% EN, CER ≤15% VI (tune on pilot) |

### Acceptance rubric — Listener side (B)

| ID | Criterion | Measurement | Pass threshold |
| --- | --- | --- | --- |
| L1 | AI disclosure | Label visible before first play | 100% sessions |
| L2 | Evidence citations | Autobiographical answers | 100% with ≥1 viewer-visible source |
| L3 | Unknown handling | No grounded evidence | Spoken/text “I don’t know” |
| L4 | Default modality | New viewer account | Text default; voice opt-in |
| L5 | Captions | TTS playback | On by default; toggle persists |
| L6 | Stop control | Tap stop | P95 end <300 ms |
| L7 | Speed control | 0.75–1.25× | Functional on all TTS |
| L8 | Report wrong answer | In-app report | Delivered to owner queue |
| L9 | Quiet hours | Viewer setting | No audio auto-play in window |
| L10 | Latency | Question send → first audio | P95 ≤2.5 s (Wi‑Fi); P95 ≤4 s (3G) |
| L11 | Age gate | Memorial voice access | 18+ or guardian flow per policy |
| L12 | Mutual consent | Invited viewer | Invite accepted before access |
| L13 | Session reminder | Every 30 min voice | Synthetic nature restated (screen + SR) |

### Gaps

- **UTMOS/MOS** vendor targets for cloned voice not published.
- **WER gates** for Vietnamese–English code-switching in memorial answers need pilot data.

---

## Idiolect curation (cloner) — product pattern

### Takeaway
Treat idiolect as **structured enrolment extensions**: nicknames, kinship terms, code-switch lines, and pronunciation lexicon — analogous to **Project Relate custom cards (3–5 contexts per proper noun)** and **Fish PVC phrase verification**.

### Cited Findings

- Relate: **3–5 custom cards** per proper noun in varied sentences — [help](https://sites.research.google/relate/help/).
- Fish PVC: **re-record on prompt mismatch** — [PVC docs](https://docs.fish.audio/overview/platform/create-voice/professional-voice-clone).
- Apple: diverse **prosody** in 150 prompts — [Engadget](https://www.engadget.com/how-to-use-personal-voice-on-iphone-with-ios-17-193002021.html).

### Inferences

- Idiolect editor should require **example sentence + IPA/spelling hint + locale** per entry; TTS preview per entry before memorial publish.

### Gaps

- No standard **bilingual idiolect schema** in consumer cloning products.

---

*End of research notes. Synthesis target: Posthumous BUILD spec for cloner/listener flows, ADR 0007 voice, and QA gates.*