# Accessibility, grief-sensitive design, multilingual (Vietnamese/English) and mobile/PWA requirements for a bereaved-family voice agent

Method note: findings come from web search result summaries plus a few URLs. Only one pass was done; full pages were mostly not opened. Items marked UNVERIFIED need checking against the primary source before they go into a spec. No turn-taking, VAD or endpointing mechanics are covered, per scope.

## 1. Accessibility standards and patterns for a voice-plus-captions conversation UI

### Takeaway
WCAG 2.2 AA applies mainly through 1.2.4 (live captions, arguably not triggered by computer-generated agent speech), 4.1.3 (status messages), 2.5.8 (24 px targets) and 2.2.1-style timing control. The practical pattern is: show agent text as a live transcript, announce only start/finish of a reply through a polite live region (not every streamed token), and keep focus stable. No leading-product implementation was verified.

### Cited Findings
- SC 1.2.4 Captions (Live) is Level AA and requires captions for live audio in synchronised media. The Understanding page says content that is completely computer generated is not "live", so agent TTS may not trigger 1.2.4 strictly; captions are still the right pattern for hearing-impaired users (inference below). — [W3C Understanding 1.2.4](https://www.w3.org/WAI/WCAG21/Understanding/captions-live), [W3C editor's draft](https://w3c.github.io/wcag/understanding/captions-live.html)
- SC 4.1.3 Status Messages (AA) requires that important changes not receiving focus can be announced by assistive technology; this is the criterion that governs aria-live announcements. — [W3C Understanding 4.1.3](https://www.w3.org/WAI/WCAG21/Understanding/status-messages)
- Practitioner guidance for streaming AI chat: use a polite live region, announce start and completion of generation, avoid announcing every streamed update (screen reader overload), scope the region to the chat widget, keep keyboard focus in the input area. Source is an Atlassian issue and blogs, not W3C; a blog claim that screen readers still miss ~30% of updates is anecdotal. — [Atlassian Rovo issue](https://jira.atlassian.com/browse/ROVO-978), [kubaik blog: 3 WCAG traps in AI chat UIs](https://kubaik.github.io/3-wcag-traps-in-ai-chat-uis/), [kubaik blog: 4 silent ARIA traps](https://kubaik.github.io/wcag-chat-fails-the-4-silent-aria-traps/), [Universal Design Ireland on live regions](https://universaldesign.ie/communications-digital/web-and-mobile-accessibility/web-accessibility-techniques/developers-introduction-and-index/use-aria-appropriately/use-aria-to-announce-updates-and-messaging)
- SC 2.5.8 Target Size (Minimum, AA, new in 2.2): pointer targets at least 24x24 CSS px unless spacing/equivalent/inline/user-agent/essential exceptions apply; the 44x44 px figure belongs to AAA 2.5.5 and is recommended for important controls. — [W3C Understanding 2.5.8](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum)

### Inferences
- Treat live captions of both the agent's speech and the user's recognised speech as a core requirement, not an extra, because bereaved and elderly users include many with hearing loss; the 1.2.4 carve-out for computer-generated audio should not be used as the reason to skip them.
- Suggested pattern: visible scrolling transcript (large text, user-adjustable size and contrast) plus a visually hidden polite live region that announces "Agent is replying" and then the finished reply, with a downloadable transcript. Use 44 px minimum targets for the mic/stop/pause/repeat controls given the elderly audience.
- Speech-rate control, hearing-impaired mode, low-vision mode and motor mode are design choices; I found no standard text prescribing them beyond the SCs above.

### Gaps
- Not researched or not found: SC 2.2.1 Timing Adjustable, 2.3.3 / prefers-reduced-motion, 2.4.3 focus order, 2.5.4 motion actuation, WCAG 2.2 text. A search for these returned nothing usable. Cite W3C pages directly when writing the spec.
- No verified teardown of how ChatGPT voice, Gemini Live, Be My Eyes or other leading products handle captions, speech-rate control or screen-reader announcements. Apple HIG and Google Material guidance were not retrieved.

## 2. Grief-sensitive conversation design, continuing bonds, crisis handling, regulators

### Takeaway
Research on griefbots is small, qualitative and split: some mourners find them helpful, often as a transitional aid, while ethicists and clinicians warn about dependence and complicated or prolonged grief. Regulators are converging on AI disclosure and child protection; crisis handling guidance says a bare hotline suggestion is not enough. No bereavement-professional guideline specific to voice recreations of the deceased was found.

### Cited Findings
- Lindemann (2022) argues deathbots may harm grieving by making users reliant on the bot to regulate grief; Krueger and Osler raise consent and data concerns about building bots from a deceased person's digital traces. — [PMC9684218](https://pmc.ncbi.nlm.nih.gov/articles/PMC9684218/) (summary via search; Lindemann paper not opened)
- A critique argues continuing bonds help only when the bereaved can make sense of the loss and that imitation loved ones may impede that; also notes clinician worries about prolonged grief disorder and says evidence of safety is thin. — [Undark opinion, 2024](https://undark.org/2024/04/04/opinion-griefbots-lack-evidence/)
- Neimeyer 2023 (10 mourners) found most users very helpful; a study of 53 therapists and grievers found strong rejection of griefbots; one small interview study found most users treated it as a transitional stage lasting under a year. — [JMIR 2026;1:e111086](https://www.jmir.org/2026/1/e111086) and [Aalborg record](https://vbn.aau.dk/da/publications/ai-and-grief-a-prospective-study-on-the-ethical-and-psychological/) (secondhand via search summary; check each paper)
- A 2026 critical discourse analysis found HereAfter AI, You, Only Virtual and similar services frame AI as a band-aid or cure for grief, and a Utrecht paper argues these products assume a "normal" grief that never says goodbye. — [Utrecht research portal](https://research-portal.uu.nl/en/publications/never-say-goodbye-assumptions-of-normal-grief-in-framings-and-por/) (the discourse analysis is the Journal of Responsible Technology paper; URL not captured)
- A 2026 Frontiers study found public perception that AI interaction can comfort, especially early in grief; measures attitudes, not bereavement outcomes. — [Frontiers in Digital Health](https://www.frontiersin.org/journals/digital-health/articles/10.3389/fdgth.2026.1852514/full)
- Counter-view: a CACM piece quotes a researcher saying there is no evidence digital tools hinder grief processing. — [CACM "Never say die"](https://cacm.acm.org/news/never-say-die)
- Crisis handling: suicide-prevention coalition guidance says a chatbot should state it is a machine when suicidal thoughts arise and redirect to trusted humans and crisis lines such as 988; experts say a hotline suggestion alone may not connect at-risk people to help. — [Psychiatric Times, Nov 2025](https://www.psychiatrictimes.com/view/making-chatbots-safe-for-suicidal-patients), [NPR, Aug 2026](https://www.npr.org/2026/08/18/nx-s1-5929575/ai-suicide-risks-mental-health)
- Jed Foundation open letter: detect acute distress and do a warm hand-off to crisis services; never encourage hiding distress from trusted adults; no method information, role play or hypotheticals about self-harm; recommends no emotionally responsive chatbot for under-18s. — [Jed Foundation](https://jedfoundation.org/open-letter-to-the-ai-and-technology-industry/)
- A 2025 evaluation found LLMs handle indirect or ambiguous risk signals poorly and fall back on formulaic replies. — [arXiv 2509.24857](https://arxiv.org/html/2509.24857v1)
- OpenAI acknowledges safeguards can degrade over long conversations. — [OpenAI, "Helping people when they need it most"](https://openai.com/index/helping-people-when-they-need-it-most/)
- EU AI Act Article 50: transparency duties (tell users they are talking to an AI; label AI-generated/deepfake content) reported as applying from 2 Aug 2026, with the Commission's non-binding transparency guidelines published 20 Jul 2026, a provisional "Omnibus" grace period to 2 Dec 2026 for machine-readable marking (50(2)) of systems already on the market, and fines up to EUR 15m or 3% of turnover. Sources are law-firm commentary and differ on which sub-paragraphs applied when. — [AI Act explorer, Article 50 guide](https://artificialintelligenceact.eu/it/transparency-rules-article-50/), [Morgan Lewis](https://www.morganlewis.com/ru/blogs/sourcingatmorganlewis/2026/08/eu-ai-acts-transparency-rules-what-went-into-effect-on-2-august), [DLA Piper](https://www.dlapiper.com/en-ae/insights/publications/2026/08/the-eus-new-guidelines-on-ai-transparency), [BSI](https://www.bsigroup.com/en-GB/insights-and-media/media-centre/press-releases/2026/august/eu-ai-act-article-50-transparency-obligations/); contradicts on scope: [CMS](https://cms.law/en/gbr/legal-updates/eu-ai-act-transparency-real-world-examples)
- FTC: Sept 2025 6(b) orders to seven chatbot companies (including Alphabet, Character Technologies, Meta, OpenAI, Snap, xAI) on testing and monitoring harms to children and teens, monetisation and data use; a study, not enforcement. — [FTC press release](https://www.ftc.gov/news-events/news/press-releases/2025/09/ftc-launches-inquiry-into-ai-chatbots-acting-as-companions)
- Australia: eSafety Age-Restricted Material Codes took effect 9 Mar 2026 and cover AI companion chatbots; they must confirm users are 18+ before allowing sexually explicit, high-impact violence or self-harm material, and self-declaration is not sufficient. — [eSafety media release](https://esafety.gov.au/newsroom/media-releases/new-industry-codes-seek-to-take-on-ai-chatbots-that-encourage-suicide-and-engage-in-sexually-explicit-conversations-with-aussie-kids), [Age-Restricted Material Codes fact sheet, Mar 2026](https://www.esafety.gov.au/sites/default/files/2026-03/Age-Restricted-Material-Codes-fact-sheet-March2026.pdf)

### Inferences
- Design requirements consistent with the evidence: always-visible AI label; no claim to be the person; no encouragement to stay or return; gentle session-length and break nudges; an easy "end for now" exit; self-harm detection routed to a human hand-off (local crisis line for the user's country, e.g. 988 in the US) rather than a one-line referral; avoid forced positivity (not sourced; an inference from the "normal grief" critique).
- Because the product speaks as a specific deceased person, the continuing-bonds risk is higher than for a generic chatbot; the "transitional use" finding suggests designing for tapering and offering human grief support, not for maximal retention.
- Evidence is too thin to justify specific numbers (session length, nudge frequency); treat these as A/B-testable owner decisions.

### Gaps
- UK ICO guidance, and the specific text of the EU Article 50 paragraphs on emotion recognition/deepfakes versus chatbots: not found; UNVERIFIED.
- Bereavement-professional bodies (e.g. Australian Centre for Grief and Bereavement, Compassionate Friends, AFSP safe-messaging text): not retrieved. No peer-reviewed guidance on break nudges, check-ins or content warnings for grief voice agents found.
- Primary papers (Lindemann, Neimeyer, Xygkou et al.) were not opened; cited via search summaries.

## 3. Elderly users and voice interfaces

### Takeaway
Studies consistently find that older adults pause more, speak in longer and more disfluent ways, and get hit by timeouts and recognition errors from commercial assistants, yet many find voice easier than conventional computing. Slower, clearer synthesised speech and pauses help comprehension.

### Cited Findings
- Older speakers show more frequent and longer pauses that can trigger timeouts or reprompts. — [Hastie et al., arXiv 1902.04393](https://arxiv.org/pdf/1902.04393)
- A month-long in-home study attributed many assistant failures to older adults' verbose and disfluent speech. — [Situated Understanding of Older Adults' Interactions with Voice Assistants, arXiv 2403.02421](https://arxiv.org/html/2403.02421v3)
- A 16-week longitudinal smart-speaker study lists pauses and other disfluencies among older users' challenges. — [Kim and Choudhury 2021 (course PDF)](https://mycourses.aalto.fi/pluginfile.php/1528210/course/section/196004/Exploring%20older%20adults%E2%80%99%20perception%20and%20use%20of%20smart%20speaker-based%20voice%20assistants_%20A%20longitudinal%20study.pdf)
- A study of low-tech older adults (Findlater et al., TOCHI 2019) found most found voice easier than traditional computing. — [PAR NSF record](https://par.nsf.gov/servlets/purl/10157638)
- CMU GetGoing inserts pauses before synthesis to make utterances easier for slower processors of speech. — [arXiv 1909.01322](https://arxiv.org/pdf/1909.01322)
- Research on speech-rate matching for elderly voice interfaces ("Talk like me"). — [PMC10132265](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC10132265/) (findings not read)
- CHI 2026 paper reports ASR errors rise for speech with cognitive-impairment traits (slower rate, lower intensity, more pauses). — [arXiv 2602.23436](https://arxiv.org/pdf/2602.23436)

### Inferences
- Requirements: user-set speech rate (default slower for TTS), repeat and "say that again simply" controls, visible captions, large targets, a simple mode with one primary button, and tolerance for long pauses (conflicts with turn-taking work owned by another researcher; coordinate).
- Grief plus age: expect slower, more halting speech; do not treat silence as end of turn in this mode.

### Gaps
- Specific numeric guidance (e.g. optimal words per minute) not extracted; no studies on bereaved elderly users specifically; Apple/Google HIG guidance for seniors not retrieved.

## 4. Vietnamese and English code-switching, diacritics and tones, dialects

### Takeaway
Vietnamese-English code-switching and regional variation are recognised open problems; public datasets exist but no regional WER breakdown for code-switching was found. FPT.AI and Viettel offer Northern, Central and Southern TTS voices; ElevenLabs Scribe claims Vietnamese and multi-language support but no tone-specific evidence was found.

### Cited Findings
- Phonetic overlap plus tones cause code-switching errors (example "lít" vs "list"); the TSPC architecture reports WER about 19.9% (v3; 20.8% in v1) beating PhoWhisper-base. Quote the latest version only. — [TSPC, arXiv 2509.05983](https://arxiv.org/abs/2509.05983v3)
- Vietnamese varies phonetically across Northern, Central and Southern regions. — [arXiv 2602.12911](https://arxiv.org/pdf/2602.12911v1)
- Datasets: ViMD (63 provincial dialects), VietPrism (code-switching with North/Central/South labels), ViMedCSS (34 h medical Vietnamese with English terms). — [VietPrism, arXiv 2609.30005](https://arxiv.org/pdf/2609.30005), [arXiv 2410.03458](https://www.arxiv.org/pdf/2410.03458)
- FPT.AI Voice Maker lists male/female voices in Northern, Central and Southern accents. — [FPT.AI](https://fpt.ai/products/fpt-ai-voice-maker/)
- Viettel AI TTS offers Northern, Central and Southern accent selectors. — [Viettel AI](https://viettelai.vn/en/chuyen-giong-noi)
- ElevenLabs says Scribe covers 90+ languages, and Scribe v3 detects and transcribes mixed languages; its Vietnamese page was found, but Vietnamese is not confirmed in the docs table. Vendor WER figures (3.1% FLEURS) are self-reported; Soniox (competitor) claims lower. — [ElevenLabs Vietnamese STT](https://elevenlabs.io/speech-to-text/vietnamese), [ElevenLabs Vietnamese launch post](https://elevenlabs.io/blog/introducing-vietnamese-norwegian-and-hungarian), [Soniox comparison](https://soniox.com/compare-stt/soniox-vs-elevenlabs/vietnamese)

### Inferences
- Output diacritics must be preserved end to end (NFC normalisation, fonts that render stacked tone marks at large sizes); a wrong tone changes meaning, so show captions and let users correct names.
- Evaluate on the product's own audio, stratified by region and by Vietnamese-with-English-terms, since public numbers are vendor or small-corpus based. Choosing a TTS voice matching the deceased's region matters for authenticity but intersects with the voice-cloning ADRs.

### Gaps
- No regional-dialect WER comparison for Google, ElevenLabs, FPT or Viettel ASR found; no verified tone-error analysis; no peer-reviewed evaluation of Vietnamese TTS naturalness across regions; Google Cloud Vietnamese docs not retrieved.

## 5. Mobile and PWA concerns

### Takeaway
On iOS, voice web apps are fragile: Web Audio needs a user-gesture unlock, microphone permission can re-prompt in standalone mode, and audio/WebRTC are suspended on screen lock or backgrounding, especially for home-screen PWAs. Design for foreground use and recover gracefully. Evidence is mostly WebKit bug threads and forums; version-specific and must be device-tested.

### Cited Findings
- Home-screen (standalone) PWA audio can stop when the app leaves the foreground, while Safari tabs keep playing. — [WebKit bug 198277](https://bugs.webkit.org/show_bug.cgi?id=198277)
- Apple forum: Web Audio and WebRTC are suspended when the screen locks or Safari backgrounds. — [Apple forum 774239](https://developer.apple.com/forums/thread/774239)
- iOS 26 reports of Web Audio working only on a PWA's first run, and HTML audio element problems in PWAs; reports conflict by iOS version. — [WebKit bug 291892](https://bugs.webkit.org/show_bug.cgi?id=291892), [WebKit bug 276016](https://bugs.webkit.org/show_bug.cgi?id=276016)
- Audio playback requires a user gesture; on real iOS devices a context can report "running" while silent unless a buffer is played inside the gesture. — [Apple forum 126342](https://developer.apple.com/forums/thread/126342) (the unlock workaround is from a library source comment, [WebAudioContextManager](https://cdn.jsdelivr.net/npm/@scandit/web-datacapture-core@8.3.1/build/js/private/customHowler/WebAudioContextManager.d.ts))
- After lock, calling getUserMedia again can restore the microphone. — [WebKit bug 211829](https://bugs.webkit.org/show_bug.cgi?id=211829)
- Microphone permission in installed iOS web apps is not persisted and re-prompts; bug 215884 appeared still open in 2024-25. — [WebKit bug 215884](https://bugs.webkit.org/show_bug.cgi?id=215884), [Apple forum 788518](https://developer.apple.com/forums/thread/788518)
- Media Session API: Safari 15+ per web.dev/caniuse; Screen Wake Lock: Safari 16.4-18.3 partial, 18.4+ supported per caniuse, but older reports say it fails for home-screen apps. — [web.dev Media Session](https://web.dev/articles/media-session), [caniuse Wake Lock](https://caniuse.com/mdn-api_wakelock), [dbushell on iOS PWA Media Session](https://dbushell.com/2023/03/20/ios-pwa-media-session-api/)

### Inferences
- Start audio from an explicit "Start conversation" tap; re-acquire the mic and show a clear "paused" banner when the page returns to foreground; request a wake lock where supported to avoid screen-lock cutoffs; offer a captions/text-only fallback for offline or permission-denied states.
- Recommend running the shipped build in Safari tab and standalone on current iOS to decide whether installing as a PWA helps or hurts. The repo's mobile choice should follow device tests, not these threads.

### Gaps
- Not verified: iOS Safari has no `beforeinstallprompt` (my recollection only; use manual Add-to-Home-Screen instructions and confirm); Android Chrome install behaviour; offline handling guidance; Bluetooth headset connect/disconnect (devicechange, route changes) handling in web voice apps; MDN pages were not fetched. No evidence found of how any leading voice web app handles these.
