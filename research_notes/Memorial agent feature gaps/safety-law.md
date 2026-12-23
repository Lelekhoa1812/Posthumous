# Safety and legal expectations for AI representations of dead people

Research as of 23 Dec 2026. Scope: grief-care safety, platform policy on deceased voices, Australian Privacy Act, EU AI Act Article 50, Vietnam personal data law, and griefbot harm research. Items marked **Unverified** were not confirmed from a primary source and must be checked before they drive a decision. This is not legal advice.

## Key question 1: Grief-care safety and harm research

### Takeaway
The evidence is thin. Harm concerns come mainly from ethics analysis and small qualitative samples. No validated clinical protocol exists. The most specific design safeguards in the literature come from the Cambridge ethics paper (2024).

### Cited Findings
- Cambridge researchers (Nowaczyk-Basińska and Hollanek, *Philosophy & Technology*) warn of psychological harm, "unwanted digital hauntings", manipulation of strongly bonded users, and commercial exploitation such as advertising in a dead relative's voice. Recommended safeguards: protocols against misuse (advertising, social media presence); consent from data donors before death, with consent prompts asking how the person would want to be remembered; age restrictions for children; consistent AI-identity transparency; opt-out and "dignified retirement" (digital funeral); no contracts that stop families suspending the service. — [Cambridge](https://www.cam.ac.uk/research/news/call-for-safeguards-to-prevent-unwanted-hauntings-by-ai-chatbots-of-dead-loved-ones) (fetched)
- The same paper cites unsolicited messages that leave families feeling "stalked by the dead", and guilt when a family cannot suspend a deadbot. — [Cambridge](https://www.cam.ac.uk/research/news/call-for-safeguards-to-prevent-unwanted-hauntings-by-ai-chatbots-of-dead-loved-ones) (fetched)
- Frontiers (2026) argues heavy reliance could worsen loneliness and hinder adjustment, and that prolonged contact with a simulated deceased person may blur reality, especially without guidance. Notes many griefbot products lack professional psychological or ethical guidance, and raises data-security and misleading-marketing concerns. — [Frontiers](https://www.frontiersin.org/journals/digital-health/articles/10.3389/fdgth.2026.1852514/full) (search snippet only)
- JMIR news feature (2026): some clinicians worry a griefbot could weaken a healthy "continuing bond" and increase prolonged grief disorder risk. One expert calls for griefbots to be used only under a mental health professional's guidance (an opinion, not a standard). — [JMIR](https://www.jmir.org/2026/1/e111086/PDF) (search snippet only)
- Small interview study (10 users, PopSci): imitation loved ones may make it harder to accept the loss; larger studies needed. — [PopSci](https://www.popsci.com/technology/ai-dead-loved-ones/) (search snippet only)
- Counter-evidence: a 2026 CU Boulder study (16 participants, per Smithsonian) found participants "largely positive", some reporting comfort or closure. — [Smithsonian](https://www.smithsonianmag.com/smart-news/would-you-chat-with-an-ai-ghost-of-a-deceased-loved-one-new-research-suggests-that-the-tech-can-provide-comfort-and-closure-180989176/) (search snippet only)
- Quasi-systematic review (2025, *Medycyna Paliatywna*): most AI bereavement tools were conversational agents or deepfakes; only five publications used data from real bereaved people. — [Termedia](https://www.termedia.pl/Bereavement-support-with-the-use-of-artificial-intelligence-a-quasi-systematic-review,59,56680,1,0.html) (search snippet only)
- Child-safety context for companion bots: Character.AI restricted open-ended chats for under-18s and added crisis pop-ups that point to suicide-prevention lines on self-harm keywords; Replika says it is adults-only. — [Fortune](https://fortune.com/2025/10/29/character-ai-ban-children-teens-chatbots-regulatory-pressure-age-verification-online-harms) (search snippet only)
- Virginia JCOTS 2026 report: at least 16 US states had passed chatbot legislation by end of July 2026, and it notes no independent, verifiable safety testing or incident reporting for commercial chatbots. — [Virginia JCOTS](https://dls.virginia.gov/commissions/jcots/Materials/2026_AI_Chatbots_Report.pdf) (search snippet only)

### Inferences
- Dependence and "haunting" risks are best handled with product rules (session limits, no unsolicited outreach, clear AI label, exit path), not only with disclaimers.
- A memorial agent that talks to children, or that simulates a child's dead parent, needs an explicit age and crisis policy. No source gives a tested threshold.
- Because the evidence base is small, product safety claims should be framed as design choices, not as proven outcomes.

### Gaps
- No APA, NICE or Australian clinical guidance on AI bereavement tools was found in search.
- No longitudinal or controlled trial of griefbot harm was found.
- Common Sense Media's testing report was mentioned in search results but its URL was not retrieved.

## Key question 2: Platform policies on voice and likeness of the deceased

### Takeaway
ElevenLabs' published rules that were retrieved require consent for cloning living people. No retrieved ElevenLabs document addresses deceased people. Treat deceased-voice cloning as requiring documented heir or estate consent, and check each provider's terms.

### Cited Findings
- ElevenLabs Prohibited Use Policy: imitating a living person's voice without explicit, informed consent is prohibited. Professional cloning requires the speaker to record a verification sample. — [ElevenLabs voice restrictions](https://elevenlabs.io/docs/help-center/product/voices/voice-cloning/are-there-any-restrictions-on-what-voices-i-can-upload-for-voice-cloning) and [use policy](https://elevenlabs.io/use-policy) (living-person wording seen via third-party summary; check the live policy)
- Legal summary (secondary): digital replicas of deceased personalities in audiovisual works or sound recordings need rights-holder consent, subject to expressive-use exceptions in California; New York requires rights-holder consent for specified commercial uses of a deceased New York-domiciled personality's name, voice or likeness. Disclosure duties and consent duties are separate: labelling AI audio does not satisfy consent. — no primary URL retrieved (**Unverified**)
- A blog claims ElevenLabs licenses deceased-person voices through estates. Not verified against company documents. — no primary URL (**Unverified**)

### Inferences
- Product requirement: voice cloning of a deceased person only with a documented consent record from the estate or heir, held before any synthesis, with revocation and deletion paths.
- Do not offer arbitrary-text speech of the deceased (consistent with the project's ADR 0007 rule on no arbitrary-text endpoint).

### Gaps
- ElevenLabs' position on deceased persons is unconfirmed. Read the current policy and voice-cloning terms directly.
- Other voice vendors' terms were not searched.

## Key question 3: Australian Privacy Act and automated decision transparency

### Takeaway
The Privacy Act defines an individual as a living person, so deceased people's information is generally outside the Act. Living family members' information in the memorial (for example, recordings of the living) is still covered. The new automated decision-making (ADM) transparency duty from 10 Dec 2026 is likely narrow for a memorial product, but must be checked.

### Cited Findings
- The Privacy and Other Legislation Amendment Act 2024 (Act No. 128) received assent 10 Dec 2024. It requires privacy policies to cover automated decision-making systems that significantly affect individuals' rights or interests. Changes must be in place by 10 Dec 2026. — [Legislation](https://www.legislation.gov.au/C2024A00128); [Allens](https://www.allens.com.au/insights-news/insights/2026/10/mandatory-automated-decision-making-disclosure-requirements-are-coming-key-takeaways-from-the-oaic-guidance/) (search snippets)
- OAIC guidance says the duty can capture systems that materially assist human decisions, not only fully automated ones. — [Corrs](https://corrs.com.au/insights/transparency-in-automated-decision-making-what-the-oaic-guidance-means-for-your-business) (search snippet only; OAIC guidance not opened)
- The ALRC's 2008 report (ALRC 108) recommended regulating use and disclosure of deceased individuals' personal information; search results do not show whether any of this was adopted. — [ALRC](https://www.alrc.gov.au/publication/for-your-information-australian-privacy-law-and-practice-alrc-report-108/8-privacy-of-deceased-individuals/introduction-117/) (search snippet only)
- NSW privacy law and Victorian health privacy law cover personal information of people dead no more than 30 years. — ALRC search snippet (secondary; **Unverified** against the statutes)

### Inferences
- Treat the deceased person's data with the same care as sensitive data anyway. Commercial pressure and reputational risk apply even where the Act does not.
- If the agent makes or materially shapes decisions about a living user (for example, which memories to show a family member), the ADM disclosure in the privacy policy is probably needed.

### Gaps
- Status of the 2024 amendments beyond the ADM duty, and any tranche 2 reform, was not confirmed.
- Whether the OAIC has changed the 10 Dec 2026 date was not confirmed.
- Whether the Privacy Act covers the deceased person's data via any amendment was not confirmed.

## Key question 4: EU AI Act transparency (Article 50)

### Takeaway
Article 50 applies from 2 Aug 2026. Providers must mark synthetic audio, image, video and text in a machine-readable format. Deployers must disclose deepfakes. A memorial voice agent built for EU users would fall under both duties.

### Cited Findings
- Art. 50(2): providers of AI systems generating synthetic audio, image, video or text must ensure machine-readable marking. Commentary notes it is unclear whether a human-visible label is also required. — [EU AI Act Service Desk, Art. 50](https://ai-act-service-desk.ec.europa.eu/en/ai-act/article-50) (search snippet)
- Art. 50(4): deployers of systems generating a deepfake (high resemblance to an existing person, object or event) must disclose that it is artificially generated or manipulated. For evidently artistic or fictional work, disclosure must not hamper enjoyment. — [Commission FAQ](https://digital-strategy.ec.europa.eu/en/faqs/transparency-obligations-under-article-50-ai-act) (search snippet)
- Personal non-professional use is exempt from some duties; open-source providers still need to comply. — same FAQ (search snippet)
- A Code of Practice on transparency of AI-generated content sets measures for marking and detection. — [Commission guidelines](https://digital-strategy.ec.europa.eu/policies/guidelines-transparency-ai-generated-content) (search snippet)

### Inferences
- A cloned voice of a dead person is likely a "deepfake" under the three-part test. Each playback should carry a visible AI label and a machine-readable marker. This matches the project's ADR 0007 rule (AI label on every playback).
- The metadata-only audio marking decision already in the project memory should be checked against the Code of Practice.

### Gaps
- Whether the deepfake test is met for a voice-only product (no image or video) was not resolved from the snippets.

## Key question 5: Vietnam personal data law

### Takeaway
Decree 13/2023 has been superseded. Since 1 Jan 2026 the governing texts are the Personal Data Protection Law (Law No. 91/2025/QH15) and Decree 356/2025/ND-CP. Under the new regime, voice-based biometric processing needs checking.

### Cited Findings
- Law 91/2025/QH15 was enacted 26 Jun 2025 and took effect 1 Jan 2026. Decree 356/2025/ND-CP (31 Dec 2025) guides it, and Decree 13/2023 ceased on the same day. — [FPF Issue Brief](https://fpf.org/wp-content/uploads/2026/01/January-2026-FPF-Issue-Brief-Making-Sense-of-Vietnams-Latest-Data-Protection-and-Governance-Regime-1.pdf); [CMS](https://cms.law/en/int/legal-updates/demystifying-vietnam-s-new-laws-regulating-data-and-navigating-key-compliance-for-businesses) (search snippets)
- The Law lists biometric data and health data among sensitive personal data. Detailed lists are deferred to the decree. User-notice rules for biometric processing were newly introduced. — [CMS](https://cms.law/en/int/legal-updates/demystifying-vietnam-s-new-laws-regulating-data-and-navigating-key-compliance-for-businesses); [PwC](https://www.pwc.com/vn/en/publications/2025/250811-personal-data-protection-law.pdf) (search snippets)
- Under Decree 13/2023 (superseded), consent was the default basis, sensitive-data subjects had to be told when consent was sought, and the controller bore the burden of proving consent. — [Tilleke](https://www.tilleke.com/insights/vietnam-issues-landmark-personal-data-protection-decree/24/) (2023 commentary, superseded)

### Inferences
- Build the consent flow to satisfy the new PDPL: explicit, recorded consent for the subject's data and for any voice sample, with proof stored.
- Vietnamese-speaking heirs and subjects make this a sensitive-data case if voice counts as biometric data.

### Gaps
- Voice is not named in any retrieved source. Whether Decree 356 defines voice as biometric data was not confirmed. Check the decree text directly.
- Whether the PDPL covers deceased persons' data was not confirmed.

## Key question 6: Concrete product requirements

Each requirement lists its basis. "Inference" means the requirement follows from the cited sources rather than being stated in one.

1. **Disclose AI identity on every session and every voice playback.** Basis: Cambridge (transparency); EU AI Act Art. 50(4); project ADR 0007.
2. **Consent before any cloning, from a verified heir or estate, recorded and revocable.** Basis: Cambridge (consent from data donors, consent prompts); ElevenLabs living-person rule (applied by inference to the deceased); Vietnam PDPL consent. Note: deceased-voice consent law is **Unverified**.
3. **No unsolicited messages, notifications or ads in the deceased person's voice or name.** Basis: Cambridge (advertising, "stalked by the dead").
4. **Session and usage limits, and a pause that the family can use.** Basis: Cambridge (overwhelming emotional weight, guilt over contracts); Frontiers (dependence).
5. **A retirement or closure path ("digital funeral") that ends the agent with a memorial record.** Basis: Cambridge (opt-out, dignified retirement).
6. **Age gate and no child-facing use of the deceased parent's persona.** Basis: Cambridge (child harm); Character.AI and Virginia JCOTS (minors' safeguards). Threshold is an inference.
7. **Crisis detection with visible helpline routing, including when the user asks about the death or joining the dead.** Basis: Character.AI crisis pop-up pattern; Frontiers and JMIR (prolonged grief concern). Inference.
8. **No simulated speech on questions the deceased could not have answered without marking them as reconstruction.** Basis: Frontiers (blurring reality); Cambridge (digital hauntings). Inference.
9. **Clinician or counsellor referral for users showing prolonged grief signs.** Basis: JMIR expert opinion (opinion only, not a standard).
10. **Store consent, labels and playback logs as evidence; keep deceased-person data out of logs.** Basis: Vietnam PDPL (controller proves consent); project invariant 7.
11. **Privacy policy statement covering any automated decision that significantly affects a living user, from 10 Dec 2026.** Basis: Privacy and Other Legislation Amendment Act 2024. Applicability to the product is an inference and should be confirmed.
12. **Do not offer arbitrary-text speech of the deceased.** Basis: project ADR 0007; consistent with Cambridge's misuse protocols.

## Open items to verify (ordered by risk)

1. Vietnam Decree 356/2025 text: whether voice is biometric data.
2. ElevenLabs and other voice vendors' deceased-person terms, read directly.
3. Australian OAIC ADM guidance and the 10 Dec 2026 commencement, read from oaic.gov.au.
4. EU Art. 50 Code of Practice on AI-generated content, to confirm the marking method.
5. Clinical guidance on AI bereavement tools from a health body, if one exists.
