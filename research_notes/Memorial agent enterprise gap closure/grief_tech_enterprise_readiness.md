# Grief-tech / Memorial AI: Enterprise Readiness Requirements (status as at 3 December 2026)

Scope: a web product where keepers upload a deceased person's records and voice samples, and family members talk to an AI representation of that person (cloned voice, always labelled AI). Users in Australia, Vietnam, the EU and the US. Vendors in scope: ElevenLabs (ASR), Fish Audio (voice-clone TTS), Google Gemini and NVIDIA NIM (LLM, embeddings).

Method and caveats:
- Research used about 14 searches and no full-text primary legal documents were fetched. Most legal points rest on law-firm or news summaries. Each should be checked against the primary text before reliance. This is research, not legal advice.
- Each item is tagged **[Enacted]**, **[Provisional]**, **[Draft/Proposal]**, **[Voluntary]** or **[Unverified]**.
- The Cambridge paper's authors, as returned by search, are Tomasz Hollanek and Katarzyna Nowaczyk-Basińska, not "Morris" and "Florian" as the brief stated. The title is "Griefbots, Deadbots, Postmortem Avatars: On Responsible Applications of Generative AI in the Digital Afterlife Industry" (Philosophy & Technology, 2024). Check the DOI before citing.

---

## 1. AI transparency and labelling law

### Takeaway
The EU and Vietnam both impose AI-content labelling duties that apply to a cloned-voice product from 2026. Under the EU AI Act, chatbot disclosure and deepfake labelling apply from 2 August 2026. Vietnam's AI Law, in force since 1 March 2026, requires visible labels for AI content that simulates a real person's voice. Australia has no enacted, griefbot-specific labelling rule that this search found. US obligations sit mainly in state publicity and digital-replica statutes.

### Cited Findings

**EU AI Act, Article 50**
- The Code of Practice on Transparency of AI-Generated Content was published in final form on 10 June 2026. Its transparency rules become applicable on 2 August 2026. Adherence is voluntary but is a practical route to show compliance. [Commission code page](https://digital-strategy.ec.europa.eu/en/policies/code-practice-ai-generated-content); [Addleshaw Goddard summary](https://www.addleshawgoddard.com/en/insights/insights-briefings/2026/technology/eu-ai-act-code-practice-marking-labelling-ai-generated-content/)
- The code has two sections: providers' marking and detection duties under Art. 50(2), and deployers' labelling of deepfakes and certain AI-generated text under Art. 50(4). Freshfields reads the final code as requiring at least two layers of machine-readable marking to meet Art. 50(2), and says no single technique meets all four Art. 50(2) criteria (effectiveness, interoperability, robustness, reliability). [Freshfields](https://www.freshfields.com/en/our-thinking/blogs/technology-quotient/eu-ai-act-unpacked-33-the-final-code-of-practice-on-transparency-of-ai-generate-102n4yx)
- Freshfields also reports that the final code drops the earlier shared taxonomy and no longer separates AI-assisted from fully AI-generated content for marking purposes. Earlier drafts were more granular. [Freshfields](https://www.freshfields.com/en/our-thinking/blogs/technology-quotient/eu-ai-act-unpacked-33-the-final-code-of-practice-on-transparency-of-ai-generate-102n4yx)
- Digital Omnibus on AI: a provisional political agreement was reached on 7 May 2026. It moves the Art. 50(2) machine-readable marking deadline from 2 August 2026 to 2 December 2026. The other Art. 50 duties, including telling users they are interacting with an AI system, stay on the 2 August 2026 date. Formal adoption and Official Journal publication were expected but could not be confirmed. [CMS](https://cms.law/en/esp/legal-updates/eu-ai-act-developments-key-political-agreement-on-the-digital-omnibus-on-ai-implementation-timeline-and-transparency-consultation); [White & Case](https://www.whitecase.com/insight-alert/eu-agrees-digital-omnibus-deal-simplify-ai-rules); [Gibson Dunn](https://www.gibsondunn.com/eu-ai-act-omnibus-agreement-postponed-high-risk-deadlines-and-other-key-changes/)
- Sources disagree on whether the Art. 50(2) grace period covers only systems already on the market before 2 August 2026 or all systems. [CMS](https://cms.law/en/esp/legal-updates/eu-ai-act-developments-key-political-agreement-on-the-digital-omnibus-on-ai-implementation-timeline-and-transparency-consultation)

**Vietnam: Law on Artificial Intelligence, No. 134/2025/QH15**
- Passed 10 December 2025, in force 1 March 2026. It replaces the AI provisions of the Law on Digital Technology Industry. [Rajah & Tann](https://www.rajahtannasia.com/viewpoints/new-law-on-artificial-intelligence-takes-effect-on-1-march-2026/); [Luat Vietnam (text)](https://english.luatvietnam.vn/law-no-134-2025-qh15-dated-december-10-2025-of-the-national-assembly-on-artificial-intelligence-422299-doc1.html)
- Providers must mark AI-generated audio, images and video in machine-readable form, as the Government prescribes. Visible labels are required for AI content that simulates a real person's appearance or voice, or recreates real events. [Luat Vietnam (labelling article)](https://english.luatvietnam.vn/legal-updates/ai-generated-images-and-videos-must-be-labelled-starting-march-1-2026-892-107386-article.html); [Duane Morris](https://blogs.duanemorris.com/vietnam/2026/03/03/vietnam-the-first-law-on-artificial-intelligence-what-you-must-know/)
- Deployers making such content public must disclose it where it could mislead about authenticity. Creative works get a lighter touch: labels must not obstruct display. [Baker McKenzie / Rajah & Tann summaries via search]
- Implementing decree: Decree 142/2026/NĐ-CP is reported as effective 1 May 2026 and covering risk classification, notification and labelling. **[Unverified]** This was not checked against the decree text. Some press overstates the scope as "all AI content must be labelled".
- Transition: providers and deployers with systems operating before 1 March 2026 get grace periods. Durations were not retrieved. [Unverified]

**Australia**
- Privacy Act tranche 2: an exposure draft (Privacy Amendment (Personal Data Protection) Bill 2026) and consultation paper were released 31 August 2026, with submissions open to 18 September 2026. About 40 proposals, including a "fair and reasonable" test and 72-hour OAIC breach reporting. Government intends to introduce it to Parliament before end-2026. **[Draft/Proposal]** [HSF Kramer](https://www.hsfkramer.com/ru/insights/2026-09/the-draft-tranche-2-privacy-act-reforms-whats-there-whats-new-and-whats-missing); [MinterEllison](https://www.minterellison.com/articles/draft-tranche-2-privacy-reforms-what-they-mean-for-businesses)
- The search returned no material on deceased persons' personal information in the tranche 2 draft. **[Unverified]**
- Not searched: Australia's AI guardrails / National AI Plan position on labelling, and any eSafety or Consumer Law rules on AI impersonation.

**Vietnam: Personal Data Protection Law, No. 91/2025/QH15**
- In force 1 January 2026, with implementing Decree 356/2025/NĐ-CP, which replaces Decree 13/2023/NĐ-CP. Extraterritorial reach to foreign organisations processing personal data of individuals in Vietnam. Expanded DPO obligations and changes to sensitive personal data. [PwC Vietnam](https://www.pwc.com/vn/en/publications/legal-news-brief/20260128-new-rules-personal-data-protection.html); [FPF issue brief (Jan 2026)](https://fpf.org/wp-content/uploads/2026/01/January-2026-FPF-Issue-Brief-Making-Sense-of-Vietnams-Latest-Data-Protection-and-Governance-Regime-1.pdf)
- Whether a deceased person's data is personal data under the PDPL was not confirmed. **[Unverified]**

**United States**
- California AB 1836 (Civ. Code §3344.1 amendments), signed 17 September 2024, Chapter 258, Statutes of 2024. Creates a cause of action for producing or distributing a deceased personality's digital voice or likeness in an expressive audiovisual work or sound recording without prior consent (estate or surviving family may consent). Exemptions include news, public affairs and sports broadcasts. Reported remedies: $10,000 or actual damages. Limitation period: 70 years after death. Removes the earlier broad "expressive works" exemption. **[Enacted, effective 1 Jan 2025]** The effective date is from general knowledge and was not verified in the search. [Governor's press release](https://www.gov.ca.gov/2024/09/17/governor-newsom-signs-bills-to-protect-digital-likeness-of-performers/); [Manatt](https://www.manatt.com/insights/newsletters/client-alert/california-enacts-a-host-of-new-ai-and-digital-rep); [Fenwick](https://www.fenwick.com/insights/publications/californias-new-ai-laws-limit-uses-of-digital-likeness)
- New York S.8391/A.8882 amends Civil Rights Law §50-f (post-mortem right of publicity). Signed 11 December 2025. Prohibits commercial use of a vocal or visual digital replica of a deceased individual without prior written consent of rights holders. Documentaries, docudramas, biographical works, and news/public affairs/sports are carved out. **[Enacted; effective date conflicting]** Katten says immediate effect; Skadden states 9 June 2026. Check the bill text. [Baker McKenzie](https://www.bakerlaw.com/insights/lights-camera-disclosures-consent-new-yorks-new-ai-laws-take-center-stage/); [Katten](https://katten.com/insights/articles/Fashions-Machine-Age); [Skadden](https://www.skadden.com/insights/publications/2026/01/two-newly-enacted-new-york-laws-will-regulate); [S.8391](https://www.nysenate.gov/legislation/bills/2025/S8391)
- Tennessee ELVIS Act, in effect 1 July 2024. Adds "voice" (actual or simulated) to the Personal Rights Protection Act. Reported to cover living and deceased individuals, though the extraterritorial reach claim is single-sourced. Fair-use treatment is disputed between sources. **[Enacted]** [Holland & Knight](https://www.hklaw.com/en/insights/publications/2024/04/first-of-its-kind-ai-law-addresses-deep-fakes-and-voice-clones); [Manatt](https://www.manatt.com/insights/newsletters/client-alert/tennessees-elvis-act-expands-publicity-rights-for); [JD Supra](https://jdsupra.com/legalnews/suspicious-minds-protecting-tennessee-1545258)

**EU: deepfake and chatbot rules for this product (inference)**
- A cloned voice of a real (deceased) person is likely to fall within the Art. 50(4) "deepfake" concept, and the product is also a chatbot under Art. 50(1). Both disclosures should be built in regardless of the Omnibus timing. This is an inference; the Art. 50 definitions were not checked against the text.

### Inferences
- Label every audio and text output as AI, and treat the label as a machine-readable marking plus a visible label. This satisfies the EU code direction, Vietnam's dual marking and visible-label rules, and the transparency norms in griefbot research.
- Plan for the EU Art. 50(2) marking deadline possibly being 2 December 2026 (today). Do not rely on the delay until adoption is confirmed in the Official Journal.
- US exposure is mainly through state publicity statutes. A cloned voice of a deceased person needs a documented consent basis from estate or next-of-kin, and a commercial-use analysis, in CA, NY and TN at minimum.

### Gaps
- Primary text of EU Art. 50 and the final code's marking technical requirements.
- Whether Omnibus has been formally adopted and published.
- Vietnam Decree 142/2026 and the AI Law implementing rules: content and status unverified.
- Australian deceased-person privacy position, and AI guardrails / labelling policy.
- Vietnam PDPL treatment of deceased individuals.
- NY effective date.

### Checklist (transparency and labelling)
- [ ] Persistent visible "AI representation" label on every conversation and every audio playback (EU Art. 50, VN visible labelling).
- [ ] Machine-readable provenance marking on generated audio (EU code, VN AI Law Art. on marking). Verify technique with counsel.
- [ ] Chatbot disclosure at session start (EU Art. 50(1)).
- [ ] Track the 2 August 2026 and 2 December 2026 dates against Omnibus status.
- [ ] Record the consent basis for each clone, per jurisdiction (see section 2).

---

## 2. Consent for voice cloning and posthumous likeness

### Takeaway
No vendor policy reviewed explicitly permits cloning a deceased person's voice on a family member's or keeper's say-so. ElevenLabs' published help text speaks to living people's explicit consent. Fish Audio's clause on deceased persons was not found. HeyGen requires documented authorisation from the legally entitled persons plus prior written vendor approval. Consent in law sits mainly with the estate or next of kin, under the state statutes above, and the EU and Vietnam positions are not resolved by these sources.

### Cited Findings
- ElevenLabs help centre: voice cloning restrictions. The use policy reportedly prohibits imitating a living person's voice without their explicit and informed consent. Unauthorised Use of Voice reports can be filed. Violations can lead to voice removal or account bans. No deceased-person clause was found. The search result that stated the living-person rule comes from a third-party summary, so treat it as unverified against the policy. [ElevenLabs voice cloning FAQ](https://elevenlabs.io/docs/help-center/product/voices/voice-cloning/are-there-any-restrictions-on-what-voices-i-can-upload-for-voice-cloning); [ElevenLabs use policy](https://elevenlabs.io/use-policy)
- ElevenLabs privacy policy: for voice cloning, it may ask users to record themselves to confirm the voice is theirs. This is self-verification, not a deceased-person mechanism. [ElevenLabs privacy](https://elevenlabs.io/privacy)
- Fish Audio: the Terms of Use (effective 18 August 2024) and enterprise terms were returned, but the search excerpts did not show any deceased-person or consent clause. **[Gap]** [Fish Audio terms](https://fish.audio/terms); [Fish Audio enterprise terms](https://fish.audio/enterprise-terms/)
- HeyGen voice supplemental terms: a deceased person's voice requires documented authorisation from the persons legally entitled to authorise the use, plus HeyGen's prior written approval. [HeyGen](https://www.heygen.com/voice-terms)
- Murf: relies on explicit written consent from the speaker for cloning and synthesis. [Murf terms](https://murf.ai/legal/terms-of-service)
- Voice.ai: prohibits impersonating real individuals, living or deceased, with intent to deceive, defraud or mislead. [Voice.ai terms](https://voice.ai/terms-of-service)
- Cambridge LCFI-linked paper (Hollanek and Nowaczyk-Basińska, 2024): designers should seek consent from data donors before they die. The authors argue a ban on deadbots for non-consenting donors would be unfeasible. Access restricted to adults; mutual consent principle; meaningful disclaimers; dignified retirement procedure; opt-out with emotional closure. [Springer](https://link.springer.com/content/pdf/10.1007/s13347-024-00744-w.pdf); [Cambridge news](https://www.cam.ac.uk/research/news/call-for-safeguards-to-prevent-unwanted-hauntings-by-ai-chatbots-of-dead-loved-ones)
- Post-mortem data principles (arXiv 2025): privacy regulations generally do not protect deceased users, so protections are limited. Proposes post-mortem data management principles. [arXiv 2509.07375](https://arxiv.org/html/2509.07375v2)
- HereAfter AI relies solely on opt-in consent from the person who records their life story and chooses who sees it. [Euronews](https://euronews.com/next/2023/03/12/the-rise-of-grief-tech-ai-is-being-used-to-bring-the-people-you-love-back-from-the-dead)

### Inferences
- The product should require a documented consent instrument per voice clone, recording: (a) whether the donor consented while alive (strongest basis); (b) if not, the estate or next-of-kin authority and its scope. Treat (b) as weaker and add a higher review bar.
- Vendor terms are the binding constraint for Fish Audio and ElevenLabs. Ask each vendor in writing whether deceased-person cloning is permitted, and record the answer before production. Do not assume silence means permission.
- Revocation: a family or estate revocation should trigger deletion of the clone at Fish Audio and any derived artefacts, and a block on regeneration. Vendor deletion mechanics were not verified.
- Use the consent rule as a policy gate in the server, not only in the UI.

### Gaps
- Fish Audio clause on deceased voices and revocation: not found.
- ElevenLabs deceased-person rule: not found; the living-person rule is only secondhand.
- Whether a surviving family member (as opposed to estate) can consent under EU or Vietnamese law.
- Revocation and deletion SLAs at vendors.

### Checklist (consent)
- [ ] Consent record per clone: donor consent (live), or estate/next-of-kin authority with scope and evidence.
- [ ] Vendor written confirmation on deceased-person cloning (Fish, ElevenLabs) before go-live.
- [ ] Revocation path that deletes voice assets at the vendor and blocks synthesis.
- [ ] Clear scope limits: no commercial use, no advertising use (see Harm section).
- [ ] Jurisdiction check: CA, NY and TN consent rules; EU and VN to be confirmed.

---

## 3. Harm research on griefbots

### Takeaway
Peer-reviewed harm evidence is still thin. The main design guidance is the 2024 Cambridge-linked paper. 2026 studies are mostly small qualitative interview or review studies. None found measured clinical outcomes or dependency rates in bereaved users.

### Cited Findings
- 2024 paper (Hollanek and Nowaczyk-Basińska, Philosophy & Technology): risks named include unwanted advertising, psychological harm, and disruption of grieving. Recommendations: sensitive retirement of deadbots, meaningful transparency via disclaimers on capabilities and risks, adults-only access, mutual consent, opt-out routes with emotional closure. [Springer](https://link.springer.com/content/pdf/10.1007/s13347-024-00744-w.pdf); [Cambridge news](https://www.cam.ac.uk/research/news/call-for-safeguards-to-prevent-unwanted-hauntings-by-ai-chatbots-of-dead-loved-ones)
- CHI EA 2026 interview study (Li and Lan, 26 deadbot users): concerns about memory distortion and dependency; calls for clinical research on long-term effects. [arXiv 2603.01017](https://arxiv.org/pdf/2603.01017) **[Attribution to CHI EA from search summary; verify]**
- Frontiers in Digital Health (2026), public perceptions study: concerns about disruption of natural grieving, inauthenticity, dependency, psychological harm. Notes many griefbot products lack professional psychological or ethical guidance. [Frontiers](https://www.frontiersin.org/journals/digital-health/articles/10.3389/fdgth.2026.1852514/full)
- JMIR (2026) review: griefbots may enable, not replace, therapy and established grief modalities; research and regulation are scarce; advises caution. [JMIR](https://www.jmir.org/2026/1/e111086)
- MIT preprint (arXiv 2602.07193, Feb 2026), on AI companions generally: abrupt discontinuation of connections can be traumatic without scaffolding. Not griefbot-specific. [arXiv 2602.07193](https://arxiv.org/pdf/2602.07193)
- Character.AI ended open-ended chat for under-18s (announced 29 October 2025, effective by 25 November 2025), using age checks including Persona. Cited regulatory pressure and lawsuits. Critics say design features driving emotional dependency are unaddressed. [Fortune](https://fortune.com/2025/10/29/character-ai-ban-children-teens-chatbots-regulatory-pressure-age-verification-online-harms)
- A US bipartisan GUARD Act would ban AI companions for minors and require chatbots to identify as non-human. Passage not confirmed. [Fortune](https://fortune.com/2025/10/29/character-ai-ban-children-teens-chatbots-regulatory-pressure-age-verification-online-harms) **[Unverified status]**

### Inferences
- Age gate to adults (18+) at account and at chat level, with verification. This matches the 2024 paper and the Character.AI direction.
- Build a retirement and closure flow (time-boxed sessions, graceful wind-down, memorialisation) rather than abrupt shutdown.
- Ban advertising, upselling and engagement prompts in the representation.
- Monitor for dependency with non-content signals (session frequency, late-night usage) without logging content (see Operational).
- Crisis routing: detect self-harm signals and hand off to human crisis support. Not sourced here; design requirement by inference.

### Gaps
- No large or longitudinal study of dependency or harm in bereaved users found.
- No 2025–2026 regulator guidance specific to griefbots found.
- Crisis-routing standards and evidence not searched.

### Checklist (harm and wellbeing)
- [ ] Adults-only access with age verification.
- [ ] Clear, repeated disclosure that the representation is AI and not the person.
- [ ] No advertising or sales prompts inside the representation.
- [ ] Retirement and closure procedure documented and tested.
- [ ] Crisis detection and escalation, with human handoff.
- [ ] Clinical or ethics review of design before launch (recommended, not sourced).

---

## 4. Safeguards: provenance, voice-clone abuse, TTS endpoint, rate limits

### Takeaway
Provenance is moving toward two-layer marking (metadata plus watermark) with detection tooling. The EU code is the most concrete source. Standards named in the brief (C2PA, AudioSeal) were not verified in this research. Abuse controls should cover the voice-clone endpoint and must not expose arbitrary-text TTS.

### Cited Findings
- EU code: providers must provide a detection tool for content their system generates; icon and label design and placement are specified. [Addleshaw Goddard](https://www.addleshawgoddard.com/en/insights/insights-briefings/2026/technology/eu-ai-act-code-practice-marking-labelling-ai-generated-content/); [Freshfields](https://www.freshfields.com/en/our-thinking/blogs/technology-quotient/eu-ai-act-unpacked-33-the-final-code-of-practice-on-transparency-of-ai-generate-102n4yx)
- ElevenLabs: unauthorised-voice reporting channel and account enforcement. [ElevenLabs use policy](https://elevenlabs.io/use-policy)
- Voice.ai and HeyGen: prohibit impersonation for deception; HeyGen requires prior written approval for deceased voices. [Voice.ai](https://voice.ai/terms-of-service); [HeyGen](https://www.heygen.com/voice-terms)

### Inferences
- Apply both C2PA-style metadata (where the codec allows) and an imperceptible audio watermark. Verify the chosen technique against EU code requirements. C2PA and AudioSeal were not checked against primary sources.
- No public endpoint accepts arbitrary text for synthesis. Synthesis input should be the representation's own generated reply, from approved evidence, only.
- Rate-limit by account and by clone: caps on synthesis minutes, requests per minute, and new clone creation. Alert on bursts.
- Restrict clone creation to verified keepers with consent records (section 2).
- Watch for re-identification attacks: a family member extracting the voice for other uses. Output-only playback and no download of raw clone assets.

### Gaps
- C2PA, AudioSeal, SynthID and their current interoperability status: not searched.
- Vendor-side abuse controls at Fish Audio and ElevenLabs beyond terms: not verified.
- Rate-limit benchmarks: not searched.

### Checklist (safeguards)
- [ ] No arbitrary-text TTS endpoint; synthesis only from the representation's approved replies.
- [ ] Watermark plus metadata provenance on all audio; detection tool available.
- [ ] Per-account and per-clone rate limits, with alerting.
- [ ] Clone asset not downloadable by users.
- [ ] Abuse reporting route for third parties whose voice may be cloned.

---

## 5. Operational requirements

### Takeaway
No operational sources were searched in this round. The requirements below are standard practice by inference and are marked as such. Treat them as a checklist to verify, not as sourced obligations.

### Cited Findings
- Vietnam PDPL: DPO expansion and extraterritorial scope are the main operational deltas for a Vietnam-facing product. [PwC Vietnam](https://www.pwc.com/vn/en/publications/legal-news-brief/20260128-new-rules-personal-data-protection.html)
- Australia tranche 2 draft: 72-hour OAIC breach reporting. [HSF Kramer](https://www.hsfkramer.com/ru/insights/2026-09/the-draft-tranche-2-privacy-act-reforms-whats-there-whats-new-and-whats-missing)
- Post-mortem data research: deceased users fall outside most privacy regimes, so retention rules must be set by policy. [arXiv 2509.07375](https://arxiv.org/html/2509.07375v2)

### Inferences (not sourced in this round)
- **Telemetry without content:** log counts, latencies, error codes, model and vendor IDs, and consent-gate outcomes. Never log transcripts, prompts, records, voice data or keys. This is consistent with the AGENTS-level invariant set for this project. Use hashed or coarse identifiers.
- **SLOs for voice agents:** time to first audio, end-to-end turn latency, ASR word error rate on sampled consented audio, synthesis failure rate, and consent-gate pass rate. Targets to be set by the team.
- **Incident response:** playbook for unauthorised clone detected, vendor breach, and harmful output. Notify affected families and regulators within the EU (GDPR, 72h), Vietnam PDPL timelines, and Australian OAIC (72h proposed).
- **Deletion and export:** keeper-initiated deletion of records, voice samples and clones, with vendor deletion confirmed in writing. Export of family-shared transcripts in a portable format, subject to the deceased's and family's rights.
- **Retention of the deceased's data:** define a retention period set by policy (no statute found that sets it), with a review trigger on keeper or estate request.
- **Encryption:** TLS in transit; encryption at rest for records, voice samples and clone references; keys held outside the database with rotation.
- **Certification:** SOC 2 Type II or ISO/IEC 27001 is commonly requested in B2B procurement. ISO/IEC 42001 is the AI management system standard. Not verified in this round.
- **Data residency:** Vietnam and EU users may require in-region storage or transfer safeguards. Not verified.

### Gaps
- Vendor SOC 2 and ISO status for ElevenLabs, Fish Audio, Google and NVIDIA: not checked.
- Australian and EU retention rules for deceased persons' data: not found.
- SLO benchmarks for voice agents: not searched.

### Checklist (operational)
- [ ] Content-free telemetry schema documented.
- [ ] SLOs defined for voice turn latency and consent-gate pass rate.
- [ ] Incident playbook covering unauthorised cloning and harmful output.
- [ ] Deletion and export flows including vendor confirmations.
- [ ] Retention policy for deceased persons' data, approved by the owner.
- [ ] Encryption and key management documented.
- [ ] Vendor security attestations (SOC 2 or ISO 27001) requested before contract.

---

## 6. What existing products do

### Takeaway
Consent-first is the common public position. HereAfter AI relies on opt-in from the person recording their own story. StoryFile records people while alive. Project December is the outlier, offering simulated chats with the dead. Character.AI is the main recent example of a companion platform restricting minors. No public policy from HereAfter, StoryFile or Project December on deceased-person consent, labelling or retirement was retrieved in this search.

### Cited Findings
- HereAfter AI: opt-in consent from users, who choose what is shared and with whom. Co-founder quoted on avoiding invented content that misrepresents the person. [Euronews](https://euronews.com/next/2023/03/12/the-rise-of-grief-tech-ai-is-being-used-to-bring-the-people-you-love-back-from-the-dead)
- StoryFile: records video and audio before death, making the person interactive. Publishes a digital-likeness position. [StoryFile](https://www.storyfile.com/news/digital-likeness-directive)
- Project December: lets users pay to chat with simulated versions of the dead. Earlier cut off from an OpenAI model in 2021 over consent concerns, then rebuilt on its own models. No consent or labelling policy retrieved. [Euronews](https://euronews.com/next/2023/03/12/the-rise-of-grief-tech-ai-is-being-used-to-bring-the-people-you-love-back-from-the-dead) (background only; the search did not return a dedicated Project December page)
- Character.AI: under-18 open-ended chat ended, age checks added. [Fortune](https://fortune.com/2025/10/29/character-ai-ban-children-teens-chatbots-regulatory-pressure-age-verification-online-harms)
- You and Only Virtual: not searched.
- Eternos: not searched.

### Inferences
- The competitive norm is consent from the subject while alive, not from family. This is the strongest position for the product to adopt and market.
- Labelling is not a visible differentiator among these products as far as this research shows. An explicit always-on AI label is a low-cost differentiator.

### Gaps
- You, Only Virtual, Eternos, Project December and HereAfter current terms and safety pages: not fetched. Current status should be checked directly.
- StoryFile's digital-likeness directive full text: not fetched.

### Checklist (competitive baseline)
- [ ] Fetch current terms and safety pages for HereAfter, StoryFile, You, Only Virtual, Eternos, Project December.
- [ ] Map each product's consent, labelling, age and retirement policy against section 2 to 3.

---

## Priority next actions (for the report writer)
1. Confirm the EU Omnibus adoption status and the Art. 50 dates from the Official Journal.
2. Get written answers from Fish Audio and ElevenLabs on deceased-person cloning and revocation.
3. Check the NY S.8391 effective date and CA AB 1836 text.
4. Verify Vietnam Decree 142/2026 and the AI Law's marking technique requirements.
5. Research the operational and certification items in section 5, which were not searched in this round.
